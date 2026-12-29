-- What every environment needs before the first person can publish: provinces,
-- districts (with districts.sql), categories, their fields and the promotion
-- plans. No people, shops or listings. Applied at every start (migrate.mjs);
-- rows that exist are left as they are, so it never undoes a change.
-- Until 28 Dec 2026 these existed only in the demo seed, so production would
-- have opened with no categories at all (OPS-12).
INSERT INTO province (code, name) VALUES
  ('MPM', 'Maputo Cidade'),
  ('MPT', 'Maputo Província'),
  ('GAZ', 'Gaza'),
  ('INH', 'Inhambane'),
  ('SOF', 'Sofala'),
  ('MAN', 'Manica'),
  ('TET', 'Tete'),
  ('ZAM', 'Zambézia'),
  ('NAM', 'Nampula'),
  ('CDL', 'Cabo Delgado'),
  ('NIA', 'Niassa')
ON CONFLICT DO NOTHING;

INSERT INTO district (id, province_code, name) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'MPM', 'Maputo Cidade'),
  ('d0000000-0000-4000-8000-000000000002', 'MPT', 'Matola'),
  ('d0000000-0000-4000-8000-000000000003', 'GAZ', 'Xai-Xai'),
  ('d0000000-0000-4000-8000-000000000004', 'INH', 'Inhambane'),
  ('d0000000-0000-4000-8000-000000000005', 'SOF', 'Beira'),
  ('d0000000-0000-4000-8000-000000000006', 'MAN', 'Chimoio'),
  ('d0000000-0000-4000-8000-000000000007', 'TET', 'Tete'),
  ('d0000000-0000-4000-8000-000000000008', 'ZAM', 'Quelimane'),
  ('d0000000-0000-4000-8000-000000000009', 'NAM', 'Nampula'),
  ('d0000000-0000-4000-8000-00000000000a', 'CDL', 'Pemba'),
  ('d0000000-0000-4000-8000-00000000000b', 'NIA', 'Lichinga')
ON CONFLICT DO NOTHING;

INSERT INTO district (id, province_code, name) VALUES
  (gen_random_uuid(), 'MPM', 'KaMpfumo'), (gen_random_uuid(), 'MPM', 'Nlhamankulu'),
  (gen_random_uuid(), 'MPM', 'KaMaxaquene'), (gen_random_uuid(), 'MPM', 'KaMavota'),
  (gen_random_uuid(), 'MPM', 'KaMubukwana'), (gen_random_uuid(), 'MPM', 'KaTembe'),
  (gen_random_uuid(), 'MPT', 'Boane'), (gen_random_uuid(), 'MPT', 'Marracuene'),
  (gen_random_uuid(), 'MPT', 'Manhiça'), (gen_random_uuid(), 'MPT', 'Namaacha'),
  (gen_random_uuid(), 'MPT', 'Moamba'), (gen_random_uuid(), 'MPT', 'Magude'),
  (gen_random_uuid(), 'MPT', 'Matutuíne'),
  (gen_random_uuid(), 'GAZ', 'Chókwè'), (gen_random_uuid(), 'GAZ', 'Bilene'),
  (gen_random_uuid(), 'GAZ', 'Chibuto'), (gen_random_uuid(), 'GAZ', 'Mandlakazi'),
  (gen_random_uuid(), 'GAZ', 'Massingir'), (gen_random_uuid(), 'GAZ', 'Chicualacuala'),
  (gen_random_uuid(), 'INH', 'Maxixe'), (gen_random_uuid(), 'INH', 'Vilankulo'),
  (gen_random_uuid(), 'INH', 'Massinga'), (gen_random_uuid(), 'INH', 'Morrumbene'),
  (gen_random_uuid(), 'INH', 'Jangamo'), (gen_random_uuid(), 'INH', 'Homoíne'),
  (gen_random_uuid(), 'SOF', 'Dondo'), (gen_random_uuid(), 'SOF', 'Nhamatanda'),
  (gen_random_uuid(), 'SOF', 'Gorongosa'), (gen_random_uuid(), 'SOF', 'Búzi'),
  (gen_random_uuid(), 'SOF', 'Marromeu'), (gen_random_uuid(), 'SOF', 'Caia'),
  (gen_random_uuid(), 'MAN', 'Gondola'), (gen_random_uuid(), 'MAN', 'Manica'),
  (gen_random_uuid(), 'MAN', 'Sussundenga'), (gen_random_uuid(), 'MAN', 'Báruè'),
  (gen_random_uuid(), 'MAN', 'Catandica'),
  (gen_random_uuid(), 'TET', 'Moatize'), (gen_random_uuid(), 'TET', 'Angónia'),
  (gen_random_uuid(), 'TET', 'Cahora Bassa'), (gen_random_uuid(), 'TET', 'Changara'),
  (gen_random_uuid(), 'TET', 'Mutarara'),
  (gen_random_uuid(), 'ZAM', 'Mocuba'), (gen_random_uuid(), 'ZAM', 'Gurué'),
  (gen_random_uuid(), 'ZAM', 'Milange'), (gen_random_uuid(), 'ZAM', 'Alto Molócuè'),
  (gen_random_uuid(), 'ZAM', 'Nicoadala'), (gen_random_uuid(), 'ZAM', 'Pebane'),
  (gen_random_uuid(), 'NAM', 'Nacala'), (gen_random_uuid(), 'NAM', 'Angoche'),
  (gen_random_uuid(), 'NAM', 'Monapo'), (gen_random_uuid(), 'NAM', 'Ribáuè'),
  (gen_random_uuid(), 'NAM', 'Malema'), (gen_random_uuid(), 'NAM', 'Moma'),
  (gen_random_uuid(), 'CDL', 'Montepuez'), (gen_random_uuid(), 'CDL', 'Mocímboa da Praia'),
  (gen_random_uuid(), 'CDL', 'Chiúre'), (gen_random_uuid(), 'CDL', 'Mueda'),
  (gen_random_uuid(), 'CDL', 'Palma'),
  (gen_random_uuid(), 'NIA', 'Cuamba'), (gen_random_uuid(), 'NIA', 'Marrupa'),
  (gen_random_uuid(), 'NIA', 'Mandimba'), (gen_random_uuid(), 'NIA', 'Mecanhelas')
ON CONFLICT DO NOTHING;

-- In the order the owner set: phones, perfume, fashion, then the rest (CAT-02).
INSERT INTO category (id, slug, name_pt, name_en, level, sort_order) VALUES
  ('c0000000-0000-4000-8000-000000000005', 'telemoveis', 'Telemóveis', 'Phones', 1, 1),
  ('c0000000-0000-4000-8000-000000000006', 'beleza', 'Perfumes e Beleza', 'Perfume & Beauty', 1, 2),
  ('c0000000-0000-4000-8000-000000000001', 'moda', 'Moda', 'Fashion', 1, 3),
  ('c0000000-0000-4000-8000-000000000002', 'electronica', 'Eletrónica', 'Electronics', 1, 4),
  ('c0000000-0000-4000-8000-000000000003', 'casa', 'Casa e Cozinha', 'Home & Kitchen', 1, 5),
  ('c0000000-0000-4000-8000-000000000007', 'viaturas', 'Viaturas', 'Vehicles', 1, 6),
  ('c0000000-0000-4000-8000-000000000008', 'imoveis', 'Imóveis', 'Real estate', 1, 7),
  ('c0000000-0000-4000-8000-000000000009', 'servicos', 'Serviços', 'Services', 1, 8),
  ('c0000000-0000-4000-8000-000000000004', 'alimentacao', 'Alimentação', 'Food', 1, 9),
  ('c0000000-0000-4000-8000-000000000011', 'eventos', 'Eventos', 'Events', 1, 10)
ON CONFLICT DO NOTHING;

-- The fields of the posting form and the filters. By category name, so it also
-- works where a category has another id.
INSERT INTO category_attribute (id, category_id, key, label_pt, label_en, data_type, options, is_variant_axis, is_filterable, is_required, sort_order)
SELECT v.id::uuid, c.id, v.key, v.label_pt, v.label_en, v.data_type, v.options::jsonb, v.is_variant_axis, v.is_filterable, v.is_required, v.sort_order
FROM (VALUES
  ('f0000000-0000-4000-8000-000000000051', 'telemoveis', 'marca', 'Marca', 'Brand', 'enum', '["Samsung", "iPhone", "Tecno", "Infinix", "Itel", "Xiaomi", "Huawei", "Nokia", "Outra"]', false, true, false, 1),
  ('f0000000-0000-4000-8000-000000000052', 'telemoveis', 'modelo', 'Modelo', 'Model', 'text', NULL, false, true, false, 2),
  ('f0000000-0000-4000-8000-000000000053', 'telemoveis', 'armazenamento', 'Memória', 'Storage', 'enum', '["32 GB", "64 GB", "128 GB", "256 GB", "512 GB", "1 TB"]', false, true, false, 3),
  ('f0000000-0000-4000-8000-000000000054', 'telemoveis', 'bateria', 'Saúde da bateria (%)', 'Battery health (%)', 'number', NULL, false, true, false, 4),
  ('f0000000-0000-4000-8000-000000000055', 'telemoveis', 'imei', 'IMEI (não aparece no anúncio)', 'IMEI (not shown on the listing)', 'text', NULL, false, false, false, 5),
  ('f0000000-0000-4000-8000-000000000061', 'beleza', 'tipo', 'Tipo', 'Type', 'enum', '["Perfume", "Creme e corpo", "Maquilhagem", "Cabelo", "Saúde", "Outro"]', false, true, false, 1),
  ('f0000000-0000-4000-8000-000000000065', 'beleza', 'autenticidade', 'Original ou inspirado?', 'Original or inspired?', 'enum', '["Original", "Inspirado noutra marca"]', false, true, false, 5),
  ('f0000000-0000-4000-8000-000000000062', 'beleza', 'marca', 'Marca', 'Brand', 'text', NULL, false, true, false, 2),
  ('f0000000-0000-4000-8000-000000000063', 'beleza', 'para', 'Para', 'For', 'enum', '["Mulher", "Homem", "Unissexo", "Criança"]', false, true, false, 3),
  ('f0000000-0000-4000-8000-000000000064', 'beleza', 'volume', 'Volume (ml)', 'Volume (ml)', 'number', NULL, false, true, false, 4),
  ('f0000000-0000-4000-8000-000000000071', 'moda', 'tipo', 'Tipo', 'Type', 'enum', '["Vestido", "Camisa ou blusa", "Calças", "Saia", "Calçado", "Capulana", "Bolsa", "Acessório", "Outro"]', false, true, false, 1),
  ('f0000000-0000-4000-8000-000000000072', 'moda', 'para', 'Para', 'For', 'enum', '["Mulher", "Homem", "Criança", "Unissexo"]', false, true, false, 2),
  ('f0000000-0000-4000-8000-000000000073', 'moda', 'tamanho', 'Tamanho', 'Size', 'enum', '["XS", "S", "M", "L", "XL", "XXL", "Tamanho único", "36", "37", "38", "39", "40", "41", "42", "43", "44"]', false, true, false, 3),
  ('f0000000-0000-4000-8000-000000000001', 'viaturas', 'marca', 'Marca', 'Make', 'enum', '["Toyota","Honda","Nissan","Mercedes","Hyundai","Mitsubishi","Outra"]', false, true, true, 1),
  ('f0000000-0000-4000-8000-000000000002', 'viaturas', 'modelo', 'Modelo', 'Model', 'text', NULL, false, true, false, 2),
  ('f0000000-0000-4000-8000-000000000003', 'viaturas', 'ano', 'Ano', 'Year', 'number', NULL, false, true, true, 3),
  ('f0000000-0000-4000-8000-000000000004', 'viaturas', 'km', 'Quilometragem', 'Mileage', 'number', NULL, false, true, false, 4),
  ('f0000000-0000-4000-8000-000000000005', 'viaturas', 'combustivel', 'Combustível', 'Fuel', 'enum', '["Gasolina","Diesel","Elétrico","Híbrido"]', false, true, false, 5),
  ('f0000000-0000-4000-8000-000000000006', 'viaturas', 'caixa', 'Caixa', 'Gearbox', 'enum', '["Manual","Automática"]', false, true, false, 6),
  ('f0000000-0000-4000-8000-000000000011', 'imoveis', 'negocio', 'Tipo', 'Type', 'enum', '["Venda","Arrendar"]', false, true, true, 1),
  ('f0000000-0000-4000-8000-000000000012', 'imoveis', 'quartos', 'Quartos', 'Bedrooms', 'number', NULL, false, true, false, 2),
  ('f0000000-0000-4000-8000-000000000013', 'imoveis', 'area', 'Área (m²)', 'Area (m²)', 'number', NULL, false, true, false, 3),
  ('f0000000-0000-4000-8000-000000000021', 'servicos', 'categoria_servico', 'Tipo de serviço', 'Service type', 'text', NULL, false, true, false, 1),
  ('f0000000-0000-4000-8000-000000000022', 'servicos', 'zona', 'Zona', 'Area', 'text', NULL, false, true, false, 2),
  ('f0000000-0000-4000-8000-000000000041', 'eventos', 'tipo', 'Tipo', 'Type', 'enum', '["Concerto","Festa","Conferência","Desporto","Feira","Casamento","Bilhetes","Outro"]', false, true, true, 1),
  ('f0000000-0000-4000-8000-000000000043', 'eventos', 'data', 'Data', 'Date', 'text', NULL, false, true, false, 2),
  ('f0000000-0000-4000-8000-000000000042', 'eventos', 'zona', 'Zona', 'Area', 'text', NULL, false, true, false, 3)
) AS v (id, slug, key, label_pt, label_en, data_type, options, is_variant_axis, is_filterable, is_required, sort_order)
JOIN category c ON c.slug = v.slug
ON CONFLICT DO NOTHING;

INSERT INTO promotion_plan (code, name_pt, name_en, kind, price_cents, duration_days, sort_order) VALUES
  ('destaque', 'Destaque', 'Featured', 'feature', 15000, 7, 1),
  ('turbo', 'Turbo', 'Turbo', 'feature', 35000, 14, 2),
  ('subir', 'Subir para o topo', 'Bump to top', 'bump', 5000, 0, 3)
ON CONFLICT DO NOTHING;
