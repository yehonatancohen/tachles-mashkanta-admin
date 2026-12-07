-- Which other sites show our embedded calculators (/embed/<calc>/), one row per day+site+calculator.
-- Written by mortgage-website /api/embed-view; holds only the host site's name and a count,
-- nothing about the people visiting that site.
CREATE TABLE IF NOT EXISTS embed_daily (
  day TEXT NOT NULL,            -- YYYY-MM-DD (UTC)
  host TEXT NOT NULL,           -- e.g. example.co.il; '' when the host page hides its referrer
  calc TEXT NOT NULL,           -- e.g. purchase-tax
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, host, calc)
);
