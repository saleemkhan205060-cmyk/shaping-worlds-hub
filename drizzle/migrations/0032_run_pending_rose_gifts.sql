-- Carrier entry with no effect of its own. The migration runner applies the pending
-- committed entry 0031_rose_gifts_chat_photo before this one, exactly as committed.
SELECT 1;