-- CAT-01: the "Empregos" (jobs) category leaves Nhonga, and its listings are
-- deleted (owner's decision, 28 Dec 2026). There is no way back from this file.
-- Photos, variants, favourites and offers of those listings go with them;
-- conversations, reviews and reports stay, without the listing.
DELETE FROM "product" WHERE "category_id" IN (SELECT "id" FROM "category" WHERE "slug" = 'empregos');
DELETE FROM "commission_rule" WHERE "category_id" IN (SELECT "id" FROM "category" WHERE "slug" = 'empregos');
DELETE FROM "category" WHERE "slug" = 'empregos';
