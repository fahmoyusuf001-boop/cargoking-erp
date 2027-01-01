-- Additive catalog fields for AYG AUTO SPARES. Existing spare rows stay as they are.
CREATE TABLE "SpareCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "defaultFits" TEXT NOT NULL DEFAULT 'BOTH',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpareCategory_name_key" ON "SpareCategory"("name");
CREATE UNIQUE INDEX "SpareCategory_prefix_key" ON "SpareCategory"("prefix");

CREATE TABLE "SparePartType" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "SparePartType_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SparePartType_categoryId_name_key" ON "SparePartType"("categoryId", "name");
ALTER TABLE "SparePartType" ADD CONSTRAINT "SparePartType_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "SpareCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SparePart" ADD COLUMN "categoryId" TEXT;
ALTER TABLE "SparePart" ADD COLUMN "fits" TEXT NOT NULL DEFAULT 'BOTH';
ALTER TABLE "SparePart" ADD COLUMN "partType" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SparePart" ADD COLUMN "position" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SparePart" ADD COLUMN "makeModel" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SparePart" ADD COLUMN "sizeSpec" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SparePart" ADD COLUMN "oemNumbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SparePart" ADD COLUMN "brand" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SparePart" ADD COLUMN "compatibleModels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SparePart" ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SparePart" ADD COLUMN "shelfLocation" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SparePart" ADD COLUMN "codeLocked" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "SparePart_fits_idx" ON "SparePart"("fits");
CREATE INDEX "SparePart_partType_idx" ON "SparePart"("partType");
ALTER TABLE "SparePart" ADD CONSTRAINT "SparePart_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "SpareCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Production spare tables are empty. Seed the starter category list only because this table is new.
INSERT INTO "SpareCategory" ("id", "name", "prefix", "defaultFits", "active") VALUES
  ('sparecat_flt', 'Filters', 'FLT', 'PRIME_MOVER', true),
  ('sparecat_brk', 'Brakes', 'BRK', 'BOTH', true),
  ('sparecat_eng', 'Engine', 'ENG', 'PRIME_MOVER', true),
  ('sparecat_elc', 'Electrical & lights', 'ELC', 'BOTH', true),
  ('sparecat_tyr', 'Tyres & wheels', 'TYR', 'BOTH', true),
  ('sparecat_lub', 'Lubricants & fluids', 'LUB', 'BOTH', true),
  ('sparecat_gen', 'General', 'GEN', 'BOTH', true),
  ('sparecat_fst', 'Bolts, wheel studs, pins & washers', 'FST', 'BOTH', true),
  ('sparecat_hos', 'Hoses, pipes & fittings', 'HOS', 'BOTH', true),
  ('sparecat_air', 'Air system', 'AIR', 'BOTH', true),
  ('sparecat_sus', 'Suspension (air bags, shocks, bushes, arms, springs)', 'SUS', 'BOTH', true),
  ('sparecat_brg', 'Bearings, seals & gaskets', 'BRG', 'BOTH', true),
  ('sparecat_con', 'Workshop consumables & tools', 'CON', 'BOTH', true),
  ('sparecat_axl', 'Axles, differential & hubs', 'AXL', 'BOTH', true),
  ('sparecat_clt', 'Clutch & gearbox', 'CLT', 'PRIME_MOVER', true),
  ('sparecat_col', 'Cooling', 'COL', 'PRIME_MOVER', true),
  ('sparecat_bat', 'Batteries', 'BAT', 'PRIME_MOVER', true),
  ('sparecat_cab', 'Cab & body', 'CAB', 'PRIME_MOVER', true),
  ('sparecat_str', 'Steering', 'STR', 'PRIME_MOVER', true),
  ('sparecat_fue', 'Fuel system', 'FUE', 'PRIME_MOVER', true),
  ('sparecat_trl', 'Trailer twist locks, landing legs & cargo securing', 'TRL', 'TRAILER', true);

INSERT INTO "SparePartType" ("id", "categoryId", "name", "aliases", "active") VALUES
  ('sparetype_fst_stud', 'sparecat_fst', 'Wheel stud', ARRAY[]::TEXT[], true),
  ('sparetype_fst_bolt', 'sparecat_fst', 'Bolt', ARRAY[]::TEXT[], true),
  ('sparetype_fst_nut', 'sparecat_fst', 'Nut', ARRAY[]::TEXT[], true),
  ('sparetype_fst_washer', 'sparecat_fst', 'Washer', ARRAY[]::TEXT[], true),
  ('sparetype_fst_pin', 'sparecat_fst', 'Pin', ARRAY[]::TEXT[], true),
  ('sparetype_lub_engine', 'sparecat_lub', 'Engine oil', ARRAY[]::TEXT[], true),
  ('sparetype_lub_atf', 'sparecat_lub', 'ATF', ARRAY[]::TEXT[], true),
  ('sparetype_lub_gear', 'sparecat_lub', 'Gear/diff oil', ARRAY[]::TEXT[], true),
  ('sparetype_lub_grease', 'sparecat_lub', 'Grease', ARRAY[]::TEXT[], true),
  ('sparetype_hos_union', 'sparecat_hos', 'Union', ARRAY[]::TEXT[], true),
  ('sparetype_hos_connector', 'sparecat_hos', 'Connector', ARRAY[]::TEXT[], true),
  ('sparetype_hos_clip', 'sparecat_hos', 'Clip', ARRAY[]::TEXT[], true),
  ('sparetype_hos_pipe', 'sparecat_hos', 'Pipe', ARRAY[]::TEXT[], true),
  ('sparetype_hos_hose', 'sparecat_hos', 'Hose', ARRAY[]::TEXT[], true),
  ('sparetype_elc_bulb', 'sparecat_elc', 'Bulb', ARRAY[]::TEXT[], true),
  ('sparetype_elc_light', 'sparecat_elc', 'Light', ARRAY[]::TEXT[], true),
  ('sparetype_elc_reflector', 'sparecat_elc', 'Reflector', ARRAY[]::TEXT[], true),
  ('sparetype_elc_wire', 'sparecat_elc', 'Wire', ARRAY[]::TEXT[], true),
  ('sparetype_elc_cable', 'sparecat_elc', 'Cable', ARRAY[]::TEXT[], true),
  ('sparetype_elc_terminal', 'sparecat_elc', 'Terminal', ARRAY[]::TEXT[], true),
  ('sparetype_elc_sensor', 'sparecat_elc', 'Sensor', ARRAY[]::TEXT[], true),
  ('sparetype_elc_switch', 'sparecat_elc', 'Switch', ARRAY[]::TEXT[], true),
  ('sparetype_flt_diesel', 'sparecat_flt', 'Diesel filter', ARRAY[]::TEXT[], true),
  ('sparetype_flt_oil', 'sparecat_flt', 'Oil filter', ARRAY[]::TEXT[], true),
  ('sparetype_flt_air', 'sparecat_flt', 'Air cleaner', ARRAY[]::TEXT[], true),
  ('sparetype_air_valve', 'sparecat_air', 'Air valve', ARRAY[]::TEXT[], true),
  ('sparetype_air_dryer', 'sparecat_air', 'Air dryer', ARRAY[]::TEXT[], true),
  ('sparetype_air_compressor', 'sparecat_air', 'Compressor', ARRAY[]::TEXT[], true),
  ('sparetype_brg_seal', 'sparecat_brg', 'Seal', ARRAY[]::TEXT[], true),
  ('sparetype_brg_gasket', 'sparecat_brg', 'Gasket', ARRAY[]::TEXT[], true),
  ('sparetype_brg_bearing', 'sparecat_brg', 'Bearing', ARRAY[]::TEXT[], true),
  ('sparetype_sus_bag', 'sparecat_sus', 'Air bag', ARRAY[]::TEXT[], true),
  ('sparetype_sus_bush', 'sparecat_sus', 'Bush', ARRAY[]::TEXT[], true),
  ('sparetype_sus_arm', 'sparecat_sus', 'Control arm / V-arm', ARRAY[]::TEXT[], true),
  ('sparetype_sus_shock', 'sparecat_sus', 'Shock absorber', ARRAY[]::TEXT[], true),
  ('sparetype_sus_equalizer', 'sparecat_sus', 'Equalizer', ARRAY[]::TEXT[], true),
  ('sparetype_sus_spring', 'sparecat_sus', 'Leaf spring', ARRAY[]::TEXT[], true),
  ('sparetype_con_silicone', 'sparecat_con', 'Silicone', ARRAY[]::TEXT[], true),
  ('sparetype_con_glue', 'sparecat_con', 'Glue', ARRAY[]::TEXT[], true),
  ('sparetype_con_wd40', 'sparecat_con', 'WD-40', ARRAY[]::TEXT[], true),
  ('sparetype_con_tape', 'sparecat_con', 'Tape', ARRAY[]::TEXT[], true),
  ('sparetype_con_tie', 'sparecat_con', 'Cable tie', ARRAY[]::TEXT[], true),
  ('sparetype_eng_belt', 'sparecat_eng', 'Fan belt', ARRAY[]::TEXT[], true),
  ('sparetype_eng_tensioner', 'sparecat_eng', 'Tensioner', ARRAY[]::TEXT[], true),
  ('sparetype_brk_booster', 'sparecat_brk', 'Brake booster', ARRAY[]::TEXT[], true),
  ('sparetype_brk_spring', 'sparecat_brk', 'Brake return spring', ARRAY[]::TEXT[], true),
  ('sparetype_brk_pad', 'sparecat_brk', 'Brake pad', ARRAY[]::TEXT[], true),
  ('sparetype_brk_lining', 'sparecat_brk', 'Brake lining', ARRAY[]::TEXT[], true),
  ('sparetype_axl_hub', 'sparecat_axl', 'Hub', ARRAY[]::TEXT[], true),
  ('sparetype_axl_cap', 'sparecat_axl', 'Wheel cap', ARRAY[]::TEXT[], true),
  ('sparetype_axl_cover', 'sparecat_axl', 'Dust cover', ARRAY[]::TEXT[], true),
  ('sparetype_axl_diff', 'sparecat_axl', 'Differential', ARRAY['diff']::TEXT[], true),
  ('sparetype_clt_clutch', 'sparecat_clt', 'Clutch plate', ARRAY[]::TEXT[], true),
  ('sparetype_clt_pressure', 'sparecat_clt', 'Pressure plate', ARRAY[]::TEXT[], true),
  ('sparetype_col_radiator', 'sparecat_col', 'Radiator', ARRAY[]::TEXT[], true),
  ('sparetype_col_pump', 'sparecat_col', 'Water pump', ARRAY[]::TEXT[], true),
  ('sparetype_col_intercooler', 'sparecat_col', 'Intercooler', ARRAY[]::TEXT[], true),
  ('sparetype_bat_battery', 'sparecat_bat', 'Battery', ARRAY[]::TEXT[], true),
  ('sparetype_cab_mirror', 'sparecat_cab', 'Mirror', ARRAY[]::TEXT[], true),
  ('sparetype_cab_wiper', 'sparecat_cab', 'Wiper', ARRAY[]::TEXT[], true),
  ('sparetype_str_tie', 'sparecat_str', 'Tie rod', ARRAY[]::TEXT[], true),
  ('sparetype_fue_injector', 'sparecat_fue', 'Injector', ARRAY[]::TEXT[], true),
  ('sparetype_fue_nozzle', 'sparecat_fue', 'Nozzle', ARRAY[]::TEXT[], true),
  ('sparetype_trl_lock', 'sparecat_trl', 'Twist lock', ARRAY[]::TEXT[], true),
  ('sparetype_trl_leg', 'sparecat_trl', 'Landing leg', ARRAY['mguu']::TEXT[], true),
  ('sparetype_trl_chain', 'sparecat_trl', 'Chain', ARRAY[]::TEXT[], true),
  ('sparetype_tyr_tyre', 'sparecat_tyr', 'Tyre', ARRAY[]::TEXT[], true),
  ('sparetype_tyr_tube', 'sparecat_tyr', 'Tube', ARRAY[]::TEXT[], true),
  ('sparetype_tyr_rim', 'sparecat_tyr', 'Rim', ARRAY[]::TEXT[], true);
