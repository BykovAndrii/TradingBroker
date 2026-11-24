// Reference data: 30 obviously made-up companies, 5 per sector.
// Prices are in cents. previousClose gives a stable "change for the day".

import type { Sector } from "../domain/types.js";

export interface InstrumentSeed {
  ticker: string;
  name: string;
  sector: Sector;
  priceCents: number;
  previousCloseCents: number;
  description: string;
}

const i = (
  ticker: string,
  name: string,
  sector: Sector,
  price: number,
  previousClose: number,
  description: string,
): InstrumentSeed => ({
  ticker,
  name,
  sector,
  priceCents: Math.round(price * 100),
  previousCloseCents: Math.round(previousClose * 100),
  description,
});

export const INSTRUMENTS: InstrumentSeed[] = [
  i("BYTW", "Bytewell Systems", "technology", 152.4, 150.1, "Cloud servers that run on very small bytes."),
  i("QBIT", "Qubit Garden Labs", "technology", 318.75, 325.0, "Grows quantum computers in greenhouses."),
  i("PXMT", "Pixelmoth Software", "technology", 47.2, 47.2, "Photo editors for nocturnal photographers."),
  i("CLBR", "Cloudberry Compute", "technology", 89.9, 86.35, "Rents out spare thinking time of data centers."),
  i("NRDL", "Nerdle Robotics", "technology", 612.0, 598.4, "Robots that solve crosswords and tidy desks."),

  i("SUNY", "Sunnyside Solar Farms", "energy", 23.15, 22.9, "Solar panels installed on cheerful rooftops."),
  i("WNDK", "Windmill & Kite Power", "energy", 64.5, 66.0, "Generates power from kites on long strings."),
  i("VLTB", "Voltabee Batteries", "energy", 131.3, 128.75, "Batteries shaped like honeycombs."),
  i("GYSR", "Geyser Ridge Thermal", "energy", 9.85, 10.4, "Heats towns with polite geysers."),
  i("TDLT", "Tidal Teacup Energy", "energy", 41.0, 40.0, "Tiny tidal turbines for calm bays."),

  i("PLWP", "Pillow Peak Health", "healthcare", 77.7, 79.15, "Sleep clinics with very soft equipment."),
  i("HRBO", "Herbal Owl Clinics", "healthcare", 18.4, 18.05, "Night-shift pharmacies run by owls."),
  i("TFDG", "Toothfairy Dental Group", "healthcare", 254.6, 250.0, "Dental chains that pay in coins."),
  i("GNGN", "Genome Gnome Biotech", "healthcare", 402.25, 415.8, "Gene research done by very small teams."),
  i("VTVL", "Vitamin Valley", "healthcare", 33.3, 33.0, "Vitamins grown in a sunny valley."),

  i("PGBK", "Piggybank Mutual", "finance", 58.6, 57.95, "Savings accounts with a ceramic touch."),
  i("LDFX", "Ledgerfox Holdings", "finance", 199.99, 201.5, "Keeps ledgers for clever foxes."),
  i("ABCN", "Abacus & Counter Bank", "finance", 12.75, 12.5, "Counts money the old-fashioned way."),
  i("PNPC", "Penny Pincher Credit", "finance", 5.05, 5.2, "Loans measured in pennies."),
  i("VLTM", "Vaultmoss Insurance", "finance", 88.0, 87.1, "Insures vaults against moss."),

  i("MFMT", "Muffin Mountain Foods", "consumer", 27.45, 26.8, "Bakes muffins the size of hills."),
  i("ODSK", "Odd Socks Apparel", "consumer", 14.2, 14.9, "Sells socks that never match."),
  i("TFTG", "Tofu Tiger Kitchens", "consumer", 36.6, 36.1, "Fast food for vegetarian tigers."),
  i("CRNY", "Crunchy Cereal Co.", "consumer", 71.15, 70.0, "Cereal that stays crunchy for a week."),
  i("NPPD", "Nap Pod Furniture", "consumer", 109.5, 112.3, "Office furniture for power naps."),

  i("BDGR", "Bolt & Badger Machinery", "industrials", 143.8, 141.2, "Heavy machines built by badgers."),
  i("CRFL", "Cranefly Construction", "industrials", 52.35, 53.0, "Very tall cranes, very thin legs."),
  i("RCCN", "Railroad Raccoon Logistics", "industrials", 66.66, 65.4, "Night trains that never lose cargo."),
  i("GRWH", "Gearwhistle Industries", "industrials", 8.9, 8.75, "Gears that whistle when well oiled."),
  i("SHPC", "Shipshape Containers", "industrials", 925.0, 910.5, "Containers stacked in perfect order."),
];
