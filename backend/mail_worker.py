"""Deliver registration notices without blocking registration or admin requests."""

import asyncio
from dataclasses import dataclass
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
import logging
import os
from pathlib import Path
import signal
import smtplib
import ssl
import sys

import asyncpg


log = logging.getLogger(__name__)
retry_minutes = (1, 5, 30)
notices = {
    "submitted": ("Registration received", "We received your PUCON registration. Your payment is pending review."),
    "confirmed": ("Payment confirmed", "Your PUCON payment has been confirmed and your registration is complete."),
    "rejected": ("Payment could not be verified", "We could not verify your PUCON payment. Please contact PUCON support."),
}


@dataclass(frozen=True)
class MailSettings:
    sender: Address
    host: str
    port: int
    support: str

    @classmethod
    def load(cls):
        sender = Address(os.environ["PUCON_SMTP_FROM_NAME"], addr_spec=os.environ["PUCON_SMTP_FROM_EMAIL"])
        support = os.environ["PUCON_SUPPORT_CONTACT"].strip()
        port = int(os.environ.get("PUCON_SMTP_PORT", "465"))
        if not sender.display_name.strip() or not support or not 1 <= port <= 65535:
            raise ValueError("Incomplete mail settings")
        return cls(sender, os.environ.get("PUCON_SMTP_HOST", "smtp.gmail.com"), port, support)


def secret(name):
    value = Path(os.environ[name]).read_text(encoding="utf-8").rstrip("\r\n")
    if not value:
        raise ValueError("Empty mail secret")
    return value


def message(settings, job):
    subject, notice = notices[job["kind"]]
    email = EmailMessage()
    email["From"] = settings.sender
    email["To"] = Address(addr_spec=job["email"])
    email["Subject"] = f"PUCON | {subject}"
    email["Date"] = formatdate(usegmt=True)
    email["Message-ID"] = f"<{job['id']}@pucon.pucit.edu.pk>"
    module = job["module_slug"].replace("-", " ").title()
    email.set_content(
        f"{notice}\n\nModule: {module}\nRegistration ID: {job['registration_id']}\n"
        f"PUCON support: {settings.support}\n"
    )
    return email


def send(settings, password, email):
    client = smtplib.SMTP_SSL(settings.host, settings.port, timeout=10, context=ssl.create_default_context())
    try:
        client.login(settings.sender.addr_spec, password)
        client.send_message(email)
    finally:
        # Closing the connection must not turn an accepted message into a retry.
        client.close()


async def deliver_one(connection, settings, password):
    # An interrupted send may already have reached SMTP. Leave its retry to an organizer.
    await connection.execute("""
        UPDATE public.registration_mail SET state = 'failed', last_error = 'Interrupted'
        WHERE state = 'sending' AND next_attempt_at <= clock_timestamp()
    """)
    async with connection.transaction():
        job = await connection.fetchrow("""
            SELECT job.id, job.registration_id, job.kind, job.attempts, recipient.email, recipient.module_slug
            FROM public.registration_mail job
            JOIN public.registration_mail_recipient recipient USING (id)
            WHERE job.state = 'queued' AND job.next_attempt_at <= clock_timestamp()
            ORDER BY job.next_attempt_at, job.id LIMIT 1 FOR UPDATE OF job SKIP LOCKED
        """)
        if job is None:
            return False
        lease = await connection.fetchval("""
            UPDATE public.registration_mail
            SET state = 'sending', attempts = attempts + 1, next_attempt_at = clock_timestamp() + interval '2 minutes'
            WHERE id = $1
            RETURNING next_attempt_at
        """, job["id"])

    try:
        email = message(settings, job)
        await asyncio.to_thread(send, settings, password, email)
    except (smtplib.SMTPException, OSError, ValueError) as error:
        code = getattr(error, "smtp_code", None)
        if isinstance(error, smtplib.SMTPRecipientsRefused):
            code = next(iter(error.recipients.values()))[0]
        permanent = isinstance(error, (ValueError, ssl.SSLCertVerificationError)) or (code is not None and code >= 500)
        attempts = job["attempts"]
        retry = retry_minutes[attempts] if not permanent and attempts < len(retry_minutes) else 0
        await connection.execute("""
            UPDATE public.registration_mail
            SET state = $2, last_error = $3, next_attempt_at = clock_timestamp() + make_interval(mins => $4)
            WHERE id = $1 AND state = 'sending' AND next_attempt_at = $5
        """, job["id"], "queued" if retry else "failed", type(error).__name__, retry, lease)
        log.warning("Mail job %s: %s%s", job["id"], type(error).__name__, " (retry queued)" if retry else "")
    else:
        await connection.execute("""
            UPDATE public.registration_mail
            SET state = CASE WHEN state = 'sending' THEN 'accepted' ELSE state END,
                accepted_at = clock_timestamp(), last_error = NULL
            WHERE id = $1 AND state IN ('sending', 'superseded') AND next_attempt_at = $2
        """, job["id"], lease)
    return True


async def run(check=False):
    settings = MailSettings.load()
    smtp_password = secret("PUCON_SMTP_PASSWORD_FILE")
    connection = await asyncpg.connect(password=secret("PUCON_MAIL_DB_PASSWORD_FILE"), timeout=5)
    try:
        if check:
            await connection.fetchval("SELECT count(*) FROM public.registration_mail WHERE false")
            return
        stopping = asyncio.Event()
        asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stopping.set)
        while not stopping.is_set():
            if not await deliver_one(connection, settings, smtp_password):
                try:
                    await asyncio.wait_for(stopping.wait(), timeout=2)
                except TimeoutError:
                    pass
    finally:
        await connection.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    try:
        if len(sys.argv) == 3 and sys.argv[1] == "--test":
            settings = MailSettings.load()
            email = EmailMessage()
            email["From"] = settings.sender
            email["To"] = Address(addr_spec=sys.argv[2])
            email["Subject"] = "PUCON | SMTP test"
            email["Date"] = formatdate(usegmt=True)
            email["Message-ID"] = make_msgid(domain="pucon.pucit.edu.pk")
            email.set_content("PUCON SMTP is configured for registration emails.")
            send(settings, secret("PUCON_SMTP_PASSWORD_FILE"), email)
            print("SMTP accepted the test email. Check the destination inbox.")
        else:
            asyncio.run(run(sys.argv[1:] == ["--check"]))
    except (KeyError, OSError, ValueError, asyncpg.PostgresError, smtplib.SMTPException) as error:
        log.error("Mail worker unavailable: %s", type(error).__name__)
        raise SystemExit(1) from None
