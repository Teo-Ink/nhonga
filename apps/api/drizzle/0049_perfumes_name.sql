-- CAT-02: perfume is one of the three categories Nhonga launches with (owner's
-- decision, 28 Dec 2026). The category keeps its address and its listings; only
-- the name changes.
UPDATE "category" SET "name_pt" = 'Perfumes e Beleza', "name_en" = 'Perfume & Beauty' WHERE "slug" = 'beleza';
-- The three categories get their own fields (scripts/reference.sql). Listings
-- that already state them in free words move to the new names.
UPDATE "product" SET "attributes" = ("attributes" - 'Marca') || jsonb_build_object('marca', "attributes"->>'Marca')
  WHERE "attributes" ? 'Marca' AND "category_id" IN (SELECT "id" FROM "category" WHERE "slug" IN ('telemoveis', 'beleza'));
UPDATE "product" SET "attributes" = ("attributes" - 'Armazenamento') || jsonb_build_object('armazenamento', regexp_replace("attributes"->>'Armazenamento', '^(\d+)\s*GB$', '\1 GB'))
  WHERE "attributes"->>'Armazenamento' ~ '^\d+\s*GB$' AND "category_id" IN (SELECT "id" FROM "category" WHERE "slug" = 'telemoveis');
UPDATE "product" SET "attributes" = ("attributes" - 'Volume' - 'Género') || '{"tipo":"Perfume","para":"Unissexo","volume":"100"}'::jsonb
  WHERE "slug" = 'perfume-importado';
