-- Rows for the page budget test (PageBudgetTests): run once, before the pages are asked, with the id of the test person as $1.
-- The app keeps its connections in JulOS and has no table of its own, so there is nothing to seed; the statement only takes the parameter.
select $1::uuid;
