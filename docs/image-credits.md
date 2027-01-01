# Demo image credits

The storefront's demo catalogue and homepage jumbotron use **real photographs**
as representative product images (a smartphone photo for the phone listing, a
capulana/African-fabric photo for the capulana, etc.). They are **not** photos
of the actual items — this is a demonstration catalogue.

## Source & licensing

All photos were retrieved through the **[Openverse](https://openverse.org) API**
(`api.openverse.org`), filtered to `source=flickr` and
`license_type=commercial`. They are therefore Creative Commons–licensed images
hosted on Flickr (`live.staticflickr.com`), typically **CC BY** or **CC BY-SA**.

- The exact image URLs are the `product_image.url` values in
  [`apps/api/scripts/seed.sql`](../apps/api/scripts/seed.sql) plus the three
  jumbotron images in [`apps/web/app/page.tsx`](../apps/web/app/page.tsx).
- `next.config.mjs` allows remote images; in production this narrows to the
  CloudFront domain.

## Before any public / production deployment

CC BY / BY-SA require **attribution** (creator, title, license, link) wherever
the image is shown. This demo is local and unpublished, so per-image credits are
not yet rendered in the UI. Before going public, either:

1. record each image's creator + license (look up each Flickr URL, or re-query
   Openverse which returns `creator`, `license`, `license_url`), and show the
   credits, **or**
2. replace these with owned/licensed product photography or CC0 images (no
   attribution required).

Nothing here should ship publicly as-is without completing attribution.

## Home hero video

- apps/web/public/hero/market.mp4 — "Aerial View of Busy African Market Street", Pexels
  (https://www.pexels.com/video/aerial-view-of-busy-african-market-street-30339600/), 1280x720.
  Pexels License: free to use, no attribution required. Downloaded and self-hosted (reflects the
  reality of local African/Mozambican street markets).

## Replaced on 30 Dec 2026 (SITE-01)

Four photos that did not show the listed product were replaced by public-domain
or CC0 photos found through Openverse (no attribution required; recorded anyway):

| Listing                                 | Creator                        | Licence            | Source                                                                                           |
| --------------------------------------- | ------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------ |
| Mel natural de Manica                   | Alabama Extension              | CC0                | https://www.flickr.com/photos/184594136@N08/51330638681                                          |
| Frigorífico combinado                   | USDAgov                        | Public domain mark | https://www.flickr.com/photos/41284017@N08/6862198794                                            |
| DJ e decoração de casamentos            | partyhelpgroup                 | Public domain mark | https://www.flickr.com/photos/159127927@N08/40456273501                                          |
| Bolsa de senhora em couro               | personalgraphic.official       | CC0                | https://www.flickr.com/photos/198895458@N04/53097411519                                          |
| Capa de telemóvel resistente            | ospp0                          | CC0                | https://www.flickr.com/photos/196301716@N03/52749995363                                          |
| Toyota Hilux 2015 4x4                   | crash71100                     | CC0                | https://www.flickr.com/photos/152930510@N02/25935604587                                          |
| Ténis desportivo                        | D Coetzee                      | CC0                | https://www.flickr.com/photos/29507259@N02/7813212954                                            |
| Óculos de sol                           | Photo Cindy                    | CC0                | https://www.flickr.com/photos/13631562@N00/7444974574                                            |
| Power bank 20000mAh                     | Cybularny                      | CC0                | https://commons.wikimedia.org/wiki/File:Powerbank_Xiaomi,_2.jpg                                  |
| Amendoim torrado 1kg                    | SeanTwice                      | CC0                | https://commons.wikimedia.org/wiki/File:Ground_nuts_raw.jpg                                      |
| [TESTE] Cabo USB-C                      | Fructibus                      | CC0                | https://commons.wikimedia.org/wiki/File:USB-C_cable_2017_A.jpg                                   |
| [TESTE] Chinelos nº 40                  | Flashdance (English Wikipedia) | Public domain      | https://commons.wikimedia.org/wiki/File:White_flip_flops_with_Brazilian_flag.jpg                 |
| [TESTE] T-shirt tamanho M               | Singhjayreena                  | CC0                | https://commons.wikimedia.org/wiki/File:Young_North_Indian_man_with_beard_in_white_t-shirt.jpg   |
| [TESTE] Corte de cabelo                 | Batholith                      | Public domain      | https://commons.wikimedia.org/wiki/File:Electric_hair_clipper_(1).jpg                            |
| [TESTE] Entrega por portador na cidade  | UnclePulltab                   | CC0                | https://commons.wikimedia.org/wiki/File:Yamaha_YBR125_food_delivery_motorcycle_in_Costa_Rica.jpg |
| [TESTE] Capa de telemóvel               | ospp0                          | CC0                | https://www.flickr.com/photos/196301716@N03/52749995363                                          |
| Smartphone Android 6.5" - 64GB          | Saimmx                         | CC0                | https://commons.wikimedia.org/wiki/File:20251110_180850_Samsung_Galaxy_A13_Front.jpg             |
| Capulana tradicional e [TESTE] Capulana | Rebeccananonof                 | CC0                | https://commons.wikimedia.org/wiki/File:African_print_material_shop.jpg                          |
| [TESTE] Perfume de bolso                | JAYASHREESATHIYAMOORTHY        | CC0                | https://commons.wikimedia.org/wiki/File:Perfume,_knights_tale.jpg                                |

The T-shirt photo shows a torso only; no face is in the frame.

Still waiting for a photo that fits: camisola da selecção (the public-domain
shirts found are club shirts with sponsors' marks), and the «[TESTE]» listings
Película de vidro and Amostra de perfume. Openverse allows 10 anonymous searches a
day; Wikimedia Commons has no such limit and is where the second batch came from.

The attribution of the remaining
CC BY / BY-SA photos is still owed before the demo catalogue is shown as final.
