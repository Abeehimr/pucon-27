ALTER TABLE public.admin_audit DROP CONSTRAINT admin_audit_action_check,
    ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
        'session_opened', 'module_settings_updated', 'discount_code_created', 'discount_code_disabled',
        'participant_corrected', 'roster_corrected', 'payment_corrected',
        'payment_confirmed', 'payment_reversed', 'registration_cancelled', 'registration_deleted'
    ));
