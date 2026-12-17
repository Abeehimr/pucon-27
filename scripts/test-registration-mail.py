"""Deliver fixture registration mail to a TLS inbox on the API container's loopback."""

import asyncio
from contextlib import asynccontextmanager
from email import policy
from email.headerregistry import Address
from email.parser import BytesParser
import os
import ssl
from unittest.mock import patch

import asyncpg

from mail_worker import MailConfigurationError, MailSettings, deliver_one


@asynccontextmanager
async def inbox():
    delivered = []
    responses = [451, 550]
    sending = asyncio.Event()
    resume = asyncio.Event()

    async def receive(reader, writer):
        async def reply(line):
            writer.write(line + b"\r\n")
            await writer.drain()

        try:
            await reply(b"220 fixture inbox")
            while line := await reader.readline():
                verb, _, argument = line.rstrip(b"\r\n").partition(b" ")
                verb = verb.upper()
                if verb == b"EHLO":
                    await reply(b"250-fixture inbox\r\n250 AUTH PLAIN")
                elif verb == b"AUTH":
                    assert argument == b"PLAIN AHB1Y29uQGV4YW1wbGUuaW52YWxpZABmaXh0dXJl"
                    await reply(b"235 authenticated")
                elif verb in (b"MAIL", b"RCPT", b"RSET"):
                    await reply(b"250 ok")
                elif verb == b"DATA":
                    await reply(b"354 send message")
                    payload = bytearray()
                    while (line := await reader.readline()) and line != b".\r\n":
                        payload.extend(line)
                    if not sending.is_set():
                        sending.set()
                        await resume.wait()
                    code = responses.pop(0) if responses else 250
                    if code == 250:
                        delivered.append(BytesParser(policy=policy.default).parsebytes(payload))
                    await reply(f"{code} fixture result".encode())
                else:
                    raise AssertionError(verb)
        finally:
            writer.close()
            await writer.wait_closed()

    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(os.environ["SSL_CERT_FILE"])
    async with await asyncio.start_server(receive, "127.0.0.1", 0, ssl=context) as server:
        yield server.sockets[0].getsockname()[1], delivered, sending, resume


async def verify():
    assert os.environ["PGDATABASE"] == "pucon_cards_test"
    with patch.dict(os.environ, {
        "PUCON_SMTP_FROM_NAME": "PUCON Fixture",
        "PUCON_SMTP_FROM_EMAIL": "sender@example.invalid",
        "PUCON_SUPPORT_CONTACT": "",
    }):
        try:
            MailSettings.load()
        except MailConfigurationError as error:
            assert "PUCON_SUPPORT_CONTACT" in str(error)
        else:
            raise AssertionError("Missing support contact was accepted.")

    owner = await asyncpg.connect(timeout=5)
    worker = None
    try:
        assert await owner.fetchval("SELECT count(*) FROM registration_mail") == 3
        first = await owner.fetchval("SELECT registration_id FROM registration_payments WHERE transfer_reference = 'TRANS-1'")
        rejection = await owner.fetchval("SELECT registration_id FROM registration_payments WHERE amount_mismatch")
        cancelled = await owner.fetchval("SELECT id FROM registrations WHERE id NOT IN ($1, $2)", first, rejection)
        await owner.execute("ALTER ROLE pucon_mail LOGIN PASSWORD 'fixture-worker-db'")
        worker = await asyncpg.connect(user="pucon_mail", password="fixture-worker-db", timeout=5)
        for role in ("pucon_public", "pucon_mail"):
            assert not await owner.fetchval(
                "SELECT has_function_privilege($1, 'pucon_api.queue_payment_rejection(uuid)', 'EXECUTE')", role,
            )
        assert not await owner.fetchval("SELECT has_table_privilege('pucon_mail', 'participant_cards', 'SELECT')")
        await owner.execute("SET ROLE pucon_admin")
        assert await owner.fetchval("SELECT pucon_api.queue_payment_rejection($1)", rejection)
        assert not await owner.fetchval("SELECT pucon_api.queue_payment_rejection($1)", rejection)
        await owner.execute("SELECT pucon_api.correct_payment($1, 'OTHER-REF', 'Fixture', 100000)", rejection)
        assert await owner.fetchval("SELECT pucon_api.apply_registration_status($1, 'confirm', NULL)", first)
        assert not await owner.fetchval("SELECT pucon_api.apply_registration_status($1, 'confirm', NULL)", first)
        assert await owner.fetchval("SELECT pucon_api.apply_registration_status($1, 'cancel', 'Fixture')", cancelled)
        await owner.execute("RESET ROLE")
        assert await owner.fetchval("SELECT status FROM registrations WHERE id = $1", rejection) == "pending"
        assert await owner.fetchval("SELECT count(*) FROM registration_mail WHERE registration_id = $1", cancelled) == 1

        async with inbox() as (port, messages, sending, resume):
            settings = MailSettings(Address("PUCON Fixture", addr_spec="pucon@example.invalid"),
                                    "localhost", port, "support@example.invalid")
            first_send = asyncio.create_task(deliver_one(worker, settings, "fixture"))
            try:
                await asyncio.wait_for(sending.wait(), timeout=10)
                async with owner.transaction():
                    assert await owner.fetchval("SELECT true FROM registration_mail WHERE state = 'sending' FOR UPDATE NOWAIT")
            finally:
                resume.set()
                assert await first_send
            transient = await owner.fetchrow("SELECT id, state, next_attempt_at FROM registration_mail WHERE attempts = 1")
            assert transient["state"] == "queued" and not messages
            assert transient["next_attempt_at"] > await owner.fetchval("SELECT clock_timestamp()")
            assert await deliver_one(worker, settings, "fixture")
            failed = await owner.fetchrow("SELECT id, registration_id FROM registration_mail WHERE state = 'failed'")
            assert failed and not messages
            await owner.execute("SET ROLE pucon_admin")
            assert await owner.fetchval("SELECT pucon_api.retry_registration_mail($1, $2)", failed["registration_id"], failed["id"])
            assert not await owner.fetchval("SELECT pucon_api.retry_registration_mail($1, $2)", failed["registration_id"], failed["id"])
            await owner.execute("RESET ROLE")
            await owner.execute("UPDATE registration_mail SET next_attempt_at = clock_timestamp() WHERE id = $1", transient["id"])
            for _ in range(5):
                assert await deliver_one(worker, settings, "fixture")
            assert not await deliver_one(worker, settings, "fixture")

        jobs = await owner.fetch("""
            SELECT job.id, job.registration_id, job.kind, job.state, card.email
            FROM registration_mail job JOIN participant_cards card ON card.id = job.captain_id
        """)
        assert len(messages) == len(jobs) == 5
        messages_by_id = {str(item["Message-ID"]): item for item in messages}
        for job in jobs:
            assert job["state"] == "accepted"
            email = messages_by_id[f"<{job['id']}@pucon.pucit.edu.pk>"]
            assert email["To"].addresses == (Address(addr_spec=job["email"]),)
            assert email["From"].addresses == (settings.sender,)
            text = email.get_content()
            assert str(job["registration_id"]) in text and settings.support in text
            assert not email.is_multipart() and "00000-0000000-" not in text
        assert sum("Payment confirmed" in item["Subject"] for item in messages) == 1
        assert sum("Payment could not be verified" in item["Subject"] for item in messages) == 1
    finally:
        if worker:
            await worker.close()
        await owner.close()


asyncio.run(verify())
print("Captain-only submission, confirmation and rejection mail reached the local TLS inbox. SMTP retries passed.")
