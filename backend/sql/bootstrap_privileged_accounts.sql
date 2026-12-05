-- Anti-Bots privileged account bootstrap.
-- Run ONLY after an operator has verified ownership of both existing accounts.
-- The script aborts unless each identity resolves to exactly one distinct user.
BEGIN;

DO $$
DECLARE
    super_admin_id UUID;
    admin_id UUID;
    super_admin_count INTEGER;
    admin_count INTEGER;
BEGIN
    SELECT COUNT(*), (array_agg(id))[1]
      INTO super_admin_count, super_admin_id
      FROM users
     WHERE lower(email) = lower('nelsondavid1954@gmail.com');

    SELECT COUNT(*), (array_agg(id))[1]
      INTO admin_count, admin_id
      FROM users
     WHERE lower(username) = lower('NlsGamerTV');

    IF super_admin_count <> 1 THEN
        RAISE EXCEPTION
          'Expected exactly one existing user for the configured super-admin email; found %',
          super_admin_count;
    END IF;

    IF admin_count <> 1 THEN
        RAISE EXCEPTION
          'Expected exactly one existing user for the configured admin username; found %',
          admin_count;
    END IF;

    IF super_admin_id = admin_id THEN
        RAISE EXCEPTION
          'The super-admin email and admin username resolve to the same account; refusing ambiguous role assignment';
    END IF;

    UPDATE users
       SET role = 'super_admin'
     WHERE id = super_admin_id;

    -- Enforce the requested global role allowlist. All other existing
    -- privileged accounts are downgraded to the standard external-user role.
    UPDATE users
       SET role = 'streamer'
     WHERE role IN ('super_admin', 'admin')
       AND id NOT IN (super_admin_id, admin_id);

    UPDATE users
       SET role = 'super_admin'
     WHERE id = super_admin_id;

    UPDATE users
       SET role = 'admin'
     WHERE id = admin_id;
END $$;

COMMIT;
