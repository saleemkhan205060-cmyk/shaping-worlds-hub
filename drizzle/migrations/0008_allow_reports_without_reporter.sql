ALTER TABLE public.post_reports ALTER COLUMN reporter_id DROP NOT NULL;
ALTER TABLE public.product_reports ALTER COLUMN reporter_id DROP NOT NULL;
COMMENT ON COLUMN public.post_reports.reporter_id IS 'NULL when the reporting account was deleted; the report is kept for safety review.';
COMMENT ON COLUMN public.product_reports.reporter_id IS 'NULL when the reporting account was deleted; the report is kept for safety review.';