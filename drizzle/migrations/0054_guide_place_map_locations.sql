ALTER TABLE public.guide_places
  ADD COLUMN latitude double precision,
  ADD COLUMN longitude double precision,
  ADD COLUMN map_address text;

ALTER TABLE public.guide_places
  ADD CONSTRAINT guide_places_latitude_range CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT guide_places_longitude_range CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);

COMMENT ON COLUMN public.guide_places.map_address IS 'Specific location used for the map pin and directions; null for multi-location listings.';

UPDATE public.guide_places SET latitude = 34.10530646, longitude = -118.3488732, map_address = '2000 N Fuller Ave, Los Angeles, CA 90046' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Runyon Canyon Park';
UPDATE public.guide_places SET latitude = 34.092198, longitude = -118.264594, map_address = '1863 Silver Lake Blvd, Los Angeles, CA 90026' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Silver Lake Dog Park';
UPDATE public.guide_places SET latitude = 34.155503, longitude = -118.286021, map_address = 'North Zoo Drive at John Ferraro Soccer Field, Los Angeles, CA 90027' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Griffith Park Off-Leash Area';
UPDATE public.guide_places SET latitude = 34.062494, longitude = -118.467569, map_address = '333 S Barrington Ave, Los Angeles, CA 90049' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Barrington Dog Park';
UPDATE public.guide_places SET latitude = 34.18631, longitude = -118.5148, map_address = '17550 Victory Blvd, Encino, CA 91406' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Sepulveda Basin Off-Leash Park';
UPDATE public.guide_places SET latitude = 33.755441, longitude = -118.139697, map_address = '5000 E Ocean Blvd, Long Beach, CA 90803' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Rosie''s Dog Beach';
UPDATE public.guide_places SET latitude = 34.062198, longitude = -118.927907, map_address = '35000 Pacific Coast Hwy, Malibu, CA 90265' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Leo Carrillo State Beach';
UPDATE public.guide_places SET latitude = 34.122017, longitude = -118.384646, map_address = '8401 Mulholland Drive, Studio City, CA 91604' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Fryman Canyon Trail';
UPDATE public.guide_places SET latitude = 34.012241, longitude = -118.370046, map_address = '4100 S La Cienega Blvd, Los Angeles, CA 90056' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Kenneth Hahn Park Trails';
UPDATE public.guide_places SET latitude = 34.079411, longitude = -118.235668, map_address = '929 Academy Road, Los Angeles, CA 90012' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Elysian Park';
UPDATE public.guide_places SET latitude = 34.01265, longitude = -118.48189, map_address = '828 Pico Blvd Suite 2, Santa Monica, CA 90405' WHERE guide_slug = 'pet-friendly-los-angeles' AND name = 'Lady & Larder';