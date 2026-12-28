-- The demonstration listing "Samsung Galaxy A14" opened with a photo of a bird
-- in a tree, also shown for "Telemóveis" on the home page. The photo of the
-- phone comes first now. Touches only this seeded row; nothing elsewhere.
UPDATE "product_image" SET "sort_order" = 0
  WHERE "id" = 'e0000000-0000-4000-8000-000000000312'
  AND EXISTS (SELECT 1 FROM "product_image" WHERE "id" = 'e0000000-0000-4000-8000-000000000222');
DELETE FROM "product_image" WHERE "id" = 'e0000000-0000-4000-8000-000000000222';
