-- Expand expenses/income without rewriting existing transaction history.
CREATE TABLE recurrence_allocation (
 "ruleId" TEXT NOT NULL REFERENCES recurrence_rule(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "accountWalletId" TEXT NOT NULL REFERENCES account_wallet(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 amount DECIMAL(24,8) NOT NULL,
 PRIMARY KEY ("ruleId", "accountWalletId"),
 CONSTRAINT recurrence_allocation_amount_check CHECK (amount>0 AND amount<'10000000000000000'::numeric AND amount=round(amount,2) AND amount NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric))
);
CREATE INDEX recurrence_allocation_accountWalletId_idx ON recurrence_allocation("accountWalletId");
INSERT INTO recurrence_allocation ("ruleId","accountWalletId",amount)
 SELECT id,"sourceId",amount FROM recurrence_rule WHERE type IN ('EXPENSE','INCOME');

CREATE OR REPLACE FUNCTION validate_transaction_shape(transaction_id TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE kind "TransactionType"; n INTEGER; entry_amount NUMERIC; cat TEXT; cat_type "CategoryType"; currency_count INTEGER; total NUMERIC;
BEGIN
 SELECT type INTO kind FROM "transaction" WHERE id=transaction_id;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT count(*) INTO n FROM ledger_entry WHERE "transactionId"=transaction_id;
 IF kind='TRANSFER' THEN
  IF (SELECT count(DISTINCT "financialAccountId") FROM ledger_entry WHERE "transactionId"=transaction_id)>1
  THEN RAISE EXCEPTION 'Transfers must stay within one financial account' USING ERRCODE='23514'; END IF;
  IF n<>2 OR (SELECT count(*) FROM ledger_entry WHERE "transactionId"=transaction_id AND amount<0)<>1
   OR (SELECT count(*) FROM ledger_entry WHERE "transactionId"=transaction_id AND amount>0)<>1
   OR EXISTS(SELECT 1 FROM ledger_entry WHERE "transactionId"=transaction_id AND "categoryId" IS NOT NULL)
  THEN RAISE EXCEPTION 'Transfers require two uncategorized opposite signed entries' USING ERRCODE='23514'; END IF;
  SELECT count(DISTINCT w.currency),sum(le.amount) INTO currency_count,total FROM ledger_entry le JOIN account_wallet aw ON aw.id=le."accountWalletId" JOIN wallet w ON w.id=aw."walletId" WHERE le."transactionId"=transaction_id;
  IF currency_count=1 AND total<>0 THEN RAISE EXCEPTION 'Same currency transfer amounts must cancel exactly' USING ERRCODE='23514'; END IF;
 ELSIF kind IN ('EXPENSE','INCOME') THEN
  IF n<1 OR (SELECT count(DISTINCT "financialAccountId") FROM ledger_entry WHERE "transactionId"=transaction_id)<>1
    OR (SELECT count(DISTINCT "categoryId") FROM ledger_entry WHERE "transactionId"=transaction_id)<>1
    OR EXISTS(SELECT 1 FROM ledger_entry le LEFT JOIN category c ON c.id=le."categoryId"
      WHERE le."transactionId"=transaction_id AND (le."categoryId" IS NULL OR c.type::text<>kind::text
      OR (kind='EXPENSE' AND le.amount>=0) OR (kind='INCOME' AND le.amount<=0)))
  THEN RAISE EXCEPTION 'Expense/income allocations require one account, one matching category and correct signs' USING ERRCODE='23514'; END IF;
  SELECT count(DISTINCT w.currency) INTO currency_count FROM ledger_entry le JOIN account_wallet aw ON aw.id=le."accountWalletId" JOIN wallet w ON w.id=aw."walletId" WHERE le."transactionId"=transaction_id;
  IF currency_count<>1 OR abs((SELECT sum(amount) FROM ledger_entry WHERE "transactionId"=transaction_id))>=10000000000000000
  THEN RAISE EXCEPTION 'Expense/income allocations require one currency and a supported total' USING ERRCODE='23514'; END IF;
 ELSE
  IF kind<>'OPENING_BALANCE' OR n<>1 OR EXISTS(SELECT 1 FROM ledger_entry WHERE "transactionId"=transaction_id AND "categoryId" IS NOT NULL)
  THEN RAISE EXCEPTION 'Opening balances require exactly one uncategorized entry' USING ERRCODE='23514'; END IF;
 END IF;
END; $$;

CREATE FUNCTION validate_recurrence_allocations(rule_id TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r recurrence_rule%ROWTYPE; n INTEGER; total NUMERIC;
BEGIN
 SELECT * INTO r FROM recurrence_rule WHERE id=rule_id;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT count(*),sum(amount) INTO n,total FROM recurrence_allocation WHERE "ruleId"=rule_id;
 IF r.type='TRANSFER' THEN
  IF n<>0 THEN RAISE EXCEPTION 'Transfers cannot have expense/income allocations' USING ERRCODE='23514'; END IF;
 ELSE
  IF n<1 OR total<>r.amount OR NOT EXISTS(SELECT 1 FROM recurrence_allocation WHERE "ruleId"=rule_id AND "accountWalletId"=r."sourceId")
    OR EXISTS(SELECT 1 FROM recurrence_allocation ra JOIN account_wallet aw ON aw.id=ra."accountWalletId" JOIN wallet w ON w.id=aw."walletId"
      JOIN account_wallet source ON source.id=r."sourceId" JOIN wallet sw ON sw.id=source."walletId"
      WHERE ra."ruleId"=rule_id AND (aw."financialAccountId"<>source."financialAccountId" OR w.currency<>sw.currency))
  THEN RAISE EXCEPTION 'Recurring allocations must match the template account, currency, source and total' USING ERRCODE='23514'; END IF;
 END IF;
END; $$;
CREATE FUNCTION check_recurrence_allocations() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='recurrence_rule' THEN
  PERFORM validate_recurrence_allocations(NEW.id);
 ELSE
  IF TG_OP<>'INSERT' THEN PERFORM validate_recurrence_allocations(OLD."ruleId"); END IF;
  IF TG_OP<>'DELETE' THEN PERFORM validate_recurrence_allocations(NEW."ruleId"); END IF;
 END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER recurrence_rule_allocations AFTER INSERT OR UPDATE ON recurrence_rule
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_recurrence_allocations();
CREATE CONSTRAINT TRIGGER recurrence_allocation_shape AFTER INSERT OR UPDATE OR DELETE ON recurrence_allocation
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_recurrence_allocations();
