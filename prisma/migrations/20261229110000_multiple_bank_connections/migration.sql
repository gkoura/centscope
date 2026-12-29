BEGIN;
-- The existing FK cascades the environment rename to private links.
ALTER TABLE bank_connection DROP CONSTRAINT bank_connection_mode_check;
UPDATE bank_connection SET mode = 'live' WHERE mode = 'revolut';

ALTER TABLE bank_connection ADD COLUMN institution TEXT;
ALTER TABLE bank_wallet_link ADD COLUMN institution TEXT;
UPDATE bank_connection SET institution = CASE mode WHEN 'sandbox' THEN 'Mock ASPSP' ELSE 'Revolut' END;
UPDATE bank_wallet_link SET institution = CASE mode WHEN 'sandbox' THEN 'Mock ASPSP' ELSE 'Revolut' END;

ALTER TABLE bank_wallet_link
    ALTER COLUMN institution SET NOT NULL,
    DROP CONSTRAINT "bank_wallet_link_userId_mode_fkey";
ALTER TABLE bank_connection
    ALTER COLUMN institution SET NOT NULL,
    ADD CONSTRAINT bank_connection_mode_check CHECK (
        (mode = 'sandbox' AND institution = 'Mock ASPSP') OR
        (mode = 'live' AND length(btrim(institution)) BETWEEN 1 AND 160)
    ),
    DROP CONSTRAINT bank_connection_pkey;
ALTER TABLE bank_connection ADD PRIMARY KEY ("userId", mode, institution);
CREATE UNIQUE INDEX "bank_connection_userId_mode_revision_key" ON bank_connection ("userId", mode, revision);
ALTER TABLE bank_wallet_link ADD CONSTRAINT "bank_wallet_link_userId_mode_institution_fkey"
    FOREIGN KEY ("userId", mode, institution) REFERENCES bank_connection ("userId", mode, institution)
    ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
