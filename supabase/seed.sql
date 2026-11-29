-- Datos iniciales: socias, categorías, líneas y productos naturales (desde los Excel)

insert into socias (nombre) values ('Raquel'), ('Ana Pérez');

insert into categorias (nombre) values ('Moda'), ('Belleza'), ('Limpieza'), ('Suplementos naturales');

insert into categoria_reparto (categoria_id, socia_id, porcentaje)
select c.id, s.id, x.p from (values
  ('Moda','Raquel',50), ('Moda','Ana Pérez',50),
  ('Belleza','Raquel',100), ('Limpieza','Raquel',100),
  ('Suplementos naturales','Ana Pérez',100)) x(cat, soc, p)
join categorias c on c.nombre = x.cat join socias s on s.nombre = x.soc;

insert into lineas (categoria_id, nombre)
select id, l from categorias, (values ('Criollos'), ('Extranjeros')) v(l) where nombre = 'Suplementos naturales';

insert into productos (codigo, nombre, precio, costo, existencia, minimo, categoria_id, linea_id)
select v.codigo, v.nombre, v.precio, v.costo, v.existencia, v.minimo, c.id, l.id
from (values
  ('CR-001', 'Aceite de ricino', 325, 150, 0, 5),
  ('CR-002', 'Aceite de rosa mosqueta', 325, 150, 0, 5),
  ('CR-003', 'Ajenjo', 295, 150, 0, 5),
  ('CR-004', 'Alcachofa', 295, 175, 0, 5),
  ('CR-005', 'Alfalfa', 295, 175, 0, 5),
  ('CR-006', 'Aloe vera', 290, 175, 0, 5),
  ('CR-007', 'Alzheimer', 320, 175, 0, 5),
  ('CR-008', 'Apetit control', 295, 175, 0, 5),
  ('CR-009', 'Artemisa', 215, 125, 0, 5),
  ('CR-010', 'Artri flex', 295, 175, 0, 5),
  ('CR-011', 'Ashwagandha', 315, 175, 0, 5),
  ('CR-012', 'Black Walnut', 250, 150, 0, 5),
  ('CR-013', 'Black walnut con ajenjo en capsulas', 315, 175, 0, 5),
  ('CR-014', 'Calcio y Magnesio/D3,  60 Cap.', 290, 175, 0, 5),
  ('CR-015', 'Carbosil', 250, 150, 0, 5),
  ('CR-016', 'Cardio flex', 295, 175, 0, 5),
  ('CR-017', 'Cascara sagrada', 290, 175, 0, 5),
  ('CR-018', 'CDS', 650, 500, 0, 5),
  ('CR-019', 'Chanca piedra', 290, 175, 0, 5),
  ('CR-020', 'Circuleg', 295, 175, 0, 5),
  ('CR-021', 'ColÃ¡geno', 295, 175, 0, 5),
  ('CR-022', 'Colesterol control', 295, 175, 0, 5),
  ('CR-023', 'Colon Cleaner', 295, 175, 0, 5),
  ('CR-024', 'Creatina', 325, 175, 0, 5),
  ('CR-025', 'Creci-Hair', 600, 400, 0, 5),
  ('CR-026', 'Cuachalalate', 275, 125, 0, 5),
  ('CR-027', 'CÃºrcuma', 295, 175, 0, 5),
  ('CR-028', 'Defender', 250, 125, 0, 5),
  ('CR-029', 'Delgalix', 295, 175, 0, 5),
  ('CR-030', 'Digestiv', 250, 125, 0, 5),
  ('CR-031', 'Echinacea Capsula', 290, 175, 0, 5),
  ('CR-032', 'Echinacea Gotero', 250, 125, 0, 5),
  ('CR-033', 'EstrÃ³genik', 295, 175, 0, 5),
  ('CR-034', 'Femenina', 315, 175, 0, 5),
  ('CR-035', 'Garsinia', 295, 175, 0, 5),
  ('CR-036', 'Gastrisan', 295, 175, 0, 5),
  ('CR-037', 'Gingo', 290, 175, 0, 5),
  ('CR-038', 'Glicem', 295, 175, 0, 5),
  ('CR-039', 'Glucosamina', 295, 175, 0, 5),
  ('CR-040', 'Gotu cola 550 mg', 315, 175, 0, 5),
  ('CR-041', 'Grape Seed', 290, 175, 0, 5),
  ('CR-042', 'L-Arginina', 295, 175, 0, 5),
  ('CR-043', 'Licorice', 315, 175, 0, 5),
  ('CR-044', 'Liver Detox', 290, 175, 0, 5),
  ('CR-045', 'Maca', 315, 175, 0, 5),
  ('CR-046', 'Magnesio Citrate,  60 cap.', 290, 175, 0, 5),
  ('CR-047', 'Melatonina', 315, 175, 0, 5),
  ('CR-048', 'Memory Support', 295, 175, 0, 5),
  ('CR-049', 'Men Forte', 325, 175, 0, 5),
  ('CR-050', 'Meno Pause', 295, 175, 0, 5)
) v(codigo, nombre, precio, costo, existencia, minimo)
join categorias c on c.nombre = 'Suplementos naturales'
join lineas l on l.categoria_id = c.id and l.nombre = 'Criollos';

insert into productos (codigo, nombre, precio, costo, existencia, minimo, categoria_id, linea_id)
select v.codigo, v.nombre, v.precio, v.costo, v.existencia, v.minimo, c.id, l.id
from (values
  ('EX-001', 'ABC Plus Multivitamina', 690, 400, 1, 3),
  ('EX-002', 'ABC plus senior multi', 650, 350, 4, 3),
  ('EX-003', 'Aceite de krill', 1020, 800, 0, 3),
  ('EX-004', 'Aceite de oregano 150mg. 180 capsulas blandas', 875, 540, 6, 3),
  ('EX-005', 'Aceite Oregano 150mg. 90 cap. Blandas', 625, 355, 3, 3),
  ('EX-006', 'Acido Alfa lipoico', 700, 430, 3, 3),
  ('EX-007', 'All Day inmune support + multivitamina', 800, 450, 0, 3),
  ('EX-008', 'Arginina', 950, 715, 0, 3),
  ('EX-009', 'Astragalus Extract', 700, 400, 0, 3),
  ('EX-010', 'B-50 100 capsulas', 750, 550, 3, 3),
  ('EX-011', 'B-complex with B-12', 450, 250, 0, 3),
  ('EX-012', 'Barrita labial de vitamina E', 300, 0, 0, 3),
  ('EX-013', 'Berberine', 765, 600, 4, 3),
  ('EX-014', 'Billberri', 750, 0, 0, 3),
  ('EX-015', 'Biotin 10000 mcg 50 tabletas', 675, 490, 5, 3),
  ('EX-016', 'Biotin 5000mcg 60 Cap', 490, 250, 2, 3),
  ('EX-017', 'Calcio Magnesium y Zin 100 Cap.', 550, 360, 9, 3),
  ('EX-018', 'Canela 1500 mg 100 cÃ¡psulas', 550, 255, 5, 3),
  ('EX-019', 'Cardo Mariano 1000 mg', 700, 275, 1, 3),
  ('EX-020', 'Cardo Mariano 250 mg', 600, 0, 0, 3),
  ('EX-021', 'CO Q-10 100mg 60 Cap', 630, 430, 5, 3),
  ('EX-022', 'Colageno en polvo. 7 onzas', 1325, 980, 3, 3),
  ('EX-023', 'Colageno Hidrolizado 180 cap.', 950, 600, 3, 3),
  ('EX-024', 'Complejo B 100 cap', 625, 415, 6, 3),
  ('EX-025', 'Creatina Extreme 1000 mg. 120 capsulas', 950, 475, 0, 3),
  ('EX-026', 'Echinacea complex 100 capsulas', 650, 315, 2, 3),
  ('EX-027', 'Ester c 1000 mg', 750, 470, 4, 3),
  ('EX-028', 'GABA 750mg 90 Cap.', 695, 470, 3, 3),
  ('EX-029', 'Garlic y Parsley 100 Cap.', 450, 240, 0, 3),
  ('EX-030', 'Glicinato de magnesio', 795, 550, 0, 3),
  ('EX-031', 'Glucosamina condroitina msm 160 capsulas', 1150, 870, 0, 3),
  ('EX-032', 'Grape seed con reverastrol', 625, 400, 0, 3),
  ('EX-033', 'Hair nails skin', 725, 430, 0, 3),
  ('EX-034', 'Lecithin 520mg 100 Cap', 485, 285, 0, 3),
  ('EX-035', 'Lisina 500mg', 600, 300, 3, 3),
  ('EX-036', 'Magnesio Citrate 90 cap.', 725, 455, 5, 3),
  ('EX-037', 'Melatonin 3 mg 120 cap', 495, 285, 4, 3),
  ('EX-038', 'Melatonina 10 mg', 495, 215, 6, 3),
  ('EX-039', 'Nexalin 60 cap', 2000, 1275, 0, 3),
  ('EX-040', 'Niacina', 500, 230, 4, 3),
  ('EX-041', 'Niacinamida 500 mg', 500, 260, 5, 3),
  ('EX-042', 'Omega 3 1000 mg 250 sotfgel', 1100, 720, 2, 3),
  ('EX-043', 'Omega 3 1000 mg 100 cap', 750, 550, 0, 3),
  ('EX-044', 'Picolinato de Chromium', 475, 275, 4, 3),
  ('EX-045', 'Picolinato de Zinc', 535, 335, 0, 3),
  ('EX-046', 'Potassium citrate 99 mg 100 tabletas', 525, 250, 5, 3),
  ('EX-047', 'Probiotico', 985, 685, 4, 3),
  ('EX-048', 'Saw Palmetto Extract', 1495, 970, 4, 3),
  ('EX-049', 'Selenium 200mcg 100 Cap.', 450, 200, 6, 3),
  ('EX-050', 'Vinagre de sidra de manzana 480 mg 200 tabletas', 600, 300, 0, 3),
  ('EX-051', 'Vitamina A 2400mcg 100 cap.', 475, 250, 4, 3),
  ('EX-052', 'Vitamina B-1', 450, 0, 0, 3),
  ('EX-053', 'Vitamina B-12', 475, 300, 7, 3),
  ('EX-054', 'Vitamina B-12 100 cap sublingual', 450, 300, 0, 3),
  ('EX-055', 'Vitamina B-6', 575, 400, 4, 3),
  ('EX-056', 'Vitamina c 1000 mg 100 capsulas', 675, 340, 3, 3),
  ('EX-057', 'Vitamina C 500mg 100 cap', 550, 350, 7, 3),
  ('EX-058', 'Vitamina D3 125 mcg 200 capsulas blandas', 725, 380, 0, 3),
  ('EX-059', 'Vitamina D3 125mcg 100 Cap.', 475, 250, 2, 3),
  ('EX-060', 'Vitamina D3 250mcg 100 Cap.', 630, 430, 10, 3),
  ('EX-061', 'Vitamina de niÃ±os en gomitas', 775, 400, 1, 3),
  ('EX-062', 'Vitamina E 450mg 50 cap', 585, 400, 5, 3),
  ('EX-063', 'Vitamina E con selenium 100 softgel', 735, 535, 2, 3),
  ('EX-064', 'Vitamina K 100 mcg', 575, 380, 1, 3),
  ('EX-065', 'Women''s multivitamin gummies 50 gummies', 675, 320, 2, 3),
  ('EX-066', 'Zinc 50 mg, 100 cap.', 525, 250, 5, 3)
) v(codigo, nombre, precio, costo, existencia, minimo)
join categorias c on c.nombre = 'Suplementos naturales'
join lineas l on l.categoria_id = c.id and l.nombre = 'Extranjeros';
