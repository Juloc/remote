-- Rows for the page budget test (PageBudgetTests): run once, before the pages are asked, with the id of the test person as $1.
-- A person has at most 50 connections and each is sealed by the app, so no SQL can seed one that opens: OwnConnectionsTests asks the pages with a full list. The statement only takes the parameter.
select $1::uuid;
