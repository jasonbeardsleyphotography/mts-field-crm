/* ═══════════════════════════════════════════════════════════════════════════
   MTS — SingleOps Catalog Reference
   ───────────────────────────────────────────────────────────────────────────
   Exported from SingleOps (item groups export). Used by OnsiteWindow's Line
   Items feature to match extracted field notes against Jason's REAL SingleOps
   catalog instead of made-up categories, and by the Job Tags picker to apply
   the same per-job tags Jason uses in SingleOps. Re-export and hand this file
   to Claude to regenerate whenever the catalog changes meaningfully.
   ═══════════════════════════════════════════════════════════════════════════ */

// 451 unique billable items, deduplicated, from the SingleOps item groups export.
export const SINGLEOPS_ITEMS = [
  // on SingleOps templates (Dec 3) but missing from the older export:
  "*PRIORITY TREE SERVICES*",
  "APRIL - SOIL SYSTEMIC - Insects/Mites",
  "Soil and Seed Installation",
  "Stump Debris Removal",
  "$300 Coupon Group",
  "$50 Coupon Group",
  "*EMERGENCY TREE SERVICES*",
  "10% off $1,000 Winter Coupon",
  "5% off $1000 Winter Coupon",
  "Adjustable Ornamental Cable Installation",
  "Aesthetic Improvement Pruning",
  "APRIL - BARK DRENCH - Borer/Weevil 3",
  "APRIL - BARK DRENCH - Disease Treatment",
  "APRIL - BARK DRENCH - EAB",
  "APRIL - BARK DRENCH - HWA",
  "APRIL - BARK DRENCH - Insect/Scale",
  "APRIL - BARK DRENCH - Scale",
  "APRIL - CUT STUMP TREATMENT - Herbicide",
  "APRIL - FOLIAR - Black Knot 2",
  "APRIL - FOLIAR - Black Knot 3",
  "APRIL - FOLIAR - Caterpillar",
  "APRIL - FOLIAR - Deciduous Disease 2",
  "APRIL - FOLIAR - Deciduous Disease 3",
  "APRIL - FOLIAR - Dormant Insects/Mites",
  "APRIL - FOLIAR - Fruit Tree 2",
  "APRIL - FOLIAR - Fruit Tree 3",
  "APRIL - FOLIAR - Juniper Blight 1",
  "APRIL - FOLIAR - Juniper Blight 2",
  "APRIL - FOLIAR - Mites",
  "APRIL - FOLIAR - Noxious Weed Treatment",
  "APRIL - FOLIAR - Spring Deer Repellent",
  "APRIL - FOLIAR - Spruce Rust Treatment 1",
  "APRIL - FOLIAR - Volutella 1",
  "APRIL - FOLIAR - Volutella 2",
  "APRIL - Organic Tick and Mosquito",
  "APRIL - SOIL CARE - Disease Resistance",
  "APRIL - SOIL CARE - Disease Resistance (HR)",
  "APRIL - SOIL CARE - pH Adjustment Decrease",
  "APRIL - SOIL CARE - Phosphorus Booster",
  "APRIL - SOIL CARE - Stress Reducer",
  "APRIL - SOIL CARE - Tree/Shrub Soil Test",
  "APRIL - SOIL SYSTEMIC - Borers",
  "APRIL - SOIL SYSTEMIC - Disease Immunity 1",
  "APRIL - SOIL SYSTEMIC - Disease Immunity 2",
  "APRIL - SOIL SYSTEMIC - Growth Regulator",
  "APRIL - SOIL SYSTEMIC - Insects/Scale",
  "APRIL - Tick and Mosquito",
  "APRIL - TRUNK INJECTION - Borer",
  "APRIL - TRUNK INJECTION - Caterpillar",
  "APRIL - TRUNK INJECTION - Disease",
  "APRIL - TRUNK INJECTION - Fireblight",
  "APRIL - TRUNK INJECTION - Insects/Scale",
  "APRIL - TRUNK INJECTION - Mites",
  "Arborist Inspection: April-June",
  "Arborist Inspection: January-March",
  "Arborist Inspection: July-September",
  "Arborist Inspection: October-December",
  "Arborist Inspection: Request Arborist Visit",
  "Arborist Inspection: Visual Cable Re-Inspection",
  "AUGUST - BARK DRENCH - Disease Treatment",
  "AUGUST - BARK DRENCH - EAB",
  "AUGUST - BARK DRENCH - HWA",
  "AUGUST - BARK DRENCH - Insect/Scale",
  "AUGUST - BARK DRENCH - Scale",
  "AUGUST - CUT STUMP TREATMENT - Herbicide",
  "AUGUST - FOLIAR - Beech Leaf 1",
  "AUGUST - FOLIAR - Beech Leaf 2",
  "AUGUST - FOLIAR - Caterpillar",
  "AUGUST - FOLIAR - Cedar Rust Treatment 1",
  "AUGUST - FOLIAR - Cedar Rust Treatment 2",
  "AUGUST - FOLIAR - Fruit Tree 6",
  "AUGUST - FOLIAR - Insects",
  "AUGUST - FOLIAR - Juniper Blight 10",
  "AUGUST - FOLIAR - Juniper Blight 9",
  "AUGUST - FOLIAR - Mites",
  "AUGUST - FOLIAR - Noxious Weed Treatment",
  "AUGUST - FOLIAR - Scale",
  "AUGUST - FOLIAR - Summer Deer Repellent",
  "AUGUST - FOLIAR - Summer Disease 3",
  "AUGUST - Organic Tick and Mosquito",
  "AUGUST - SOIL CARE - Disease Resistance",
  "AUGUST - SOIL CARE - Drought Stress Mitigation",
  "AUGUST - SOIL CARE - Fertilization",
  "AUGUST - SOIL CARE - Foliar Nutrient Analysis",
  "AUGUST - SOIL CARE - pH Adjustment Decrease",
  "AUGUST - SOIL CARE - Stress Reducer",
  "AUGUST - SOIL CARE - Tree/Shrub Soil Test",
  "AUGUST - SOIL CARE - Watering 5",
  "AUGUST - SOIL CARE - Watering 6",
  "AUGUST - SOIL SYSTEMIC - Borers",
  "AUGUST - SOIL SYSTEMIC - Growth Regulator",
  "AUGUST - SOIL SYSTEMIC - Insects/Scale",
  "AUGUST - Tick and Mosquito",
  "AUGUST - TRUNK INJECTION - Beech Leaf Disease - Macro",
  "AUGUST - TRUNK INJECTION - Borer",
  "AUGUST - TRUNK INJECTION - Caterpillar",
  "AUGUST - TRUNK INJECTION - Caterpillar HR",
  "AUGUST - TRUNK INJECTION - Disease",
  "AUGUST - TRUNK INJECTION - EAB",
  "AUGUST - TRUNK INJECTION - Insects/Scale",
  "AUGUST - TRUNK INJECTION - Mites",
  "AUGUST - TRUNK INJECTION - Nutrients",
  "AUGUST - TRUNK INJECTION - Sycamore Anthracnose 0-30 in.",
  "AUGUST - TRUNK INJECTION - Sycamore Anthracnose 30+ in.",
  "AUGUST - TRUNK PAINTING - Deer Repellent",
  "Brace Rod Support System",
  "Call Back Services",
  "Clearance Pruning",
  "COUPON: $100 Signing Bonus",
  "COUPON: $200 off $1,000 or more",
  "COUPON: $50 off $500 or more",
  "COUPON: FEBRUARY SPECIAL 10% OFF!",
  "DECEMBER - SOIL CARE - Tree/Shrub Soil Test",
  "Density Reduction Pruning",
  "Dynamic Cabling System Installation",
  "Existing Brush/Wood Removal",
  "FEBRUARY - SOIL CARE - Tree/Shrub Soil Test",
  "GTC TEST GROUP",
  "JANUARY - SOIL CARE - Tree/Shrub Soil Test",
  "JULY  - SOIL CARE - Foliar Nutrient Analysis",
  "JULY - BARK DRENCH - Disease Treatment",
  "JULY - BARK DRENCH - EAB",
  "JULY - BARK DRENCH - HWA",
  "JULY - BARK DRENCH - Insect/Scale",
  "JULY - BARK DRENCH - Scale",
  "JULY - CUT STUMP TREATMENT - Herbicide",
  "JULY - FOLIAR - Caterpillar",
  "JULY - FOLIAR - Fruit Tree 5",
  "JULY - FOLIAR - Insects",
  "JULY - FOLIAR - Juniper Blight 7",
  "JULY - FOLIAR - Juniper Blight 8",
  "JULY - FOLIAR - Mites",
  "JULY - FOLIAR - Noxious Weed Treatment",
  "JULY - FOLIAR - Scale",
  "JULY - FOLIAR - Summer Deer Repellent",
  "JULY - FOLIAR - Summer Disease 2",
  "JULY - Organic Tick and Mosquito",
  "JULY - SOIL CARE - Disease Resistance",
  "JULY - SOIL CARE - Drought Stress Mitigation",
  "JULY - SOIL CARE - pH Adjustment Decrease",
  "JULY - SOIL CARE - Stress Reducer",
  "JULY - SOIL CARE - SUMMER FERTILIZER",
  "JULY - SOIL CARE - Tree/Shrub Soil Test",
  "JULY - SOIL CARE - Watering 3",
  "JULY - SOIL CARE - Watering 4",
  "JULY - SOIL SYSTEMIC - Borers",
  "JULY - SOIL SYSTEMIC - Growth Regulator",
  "JULY - SOIL SYSTEMIC - Insects/Scale",
  "JULY - Tick and Mosquito",
  "JULY - TRUNK INJECTION - Beech Leaf Disease - Macro",
  "JULY - TRUNK INJECTION - Borer",
  "JULY - TRUNK INJECTION - Caterpillar",
  "JULY - TRUNK INJECTION - Caterpillar HR",
  "JULY - TRUNK INJECTION - Disease",
  "JULY - TRUNK INJECTION - EAB",
  "JULY - TRUNK INJECTION - Insects/Scale",
  "JULY - TRUNK INJECTION - Mites",
  "JULY - TRUNK INJECTION - Nutrients",
  "JULY - TRUNK INJECTION - Sycamore Anthracnose 0-30 in.",
  "JULY - TRUNK INJECTION - Sycamore Anthracnose 30+ in.",
  "JUNE - BARK DRENCH - Borer",
  "JUNE - BARK DRENCH - Borer/Weevil 5",
  "JUNE - BARK DRENCH - Disease Treatment",
  "JUNE - BARK DRENCH - EAB",
  "JUNE - BARK DRENCH - HWA",
  "JUNE - BARK DRENCH - Insect/Scale",
  "JUNE - BARK DRENCH - Scale",
  "JUNE - CUT STUMP TREATMENT - Herbicide",
  "JUNE - FOLIAR - Caterpillar",
  "JUNE - FOLIAR - Deciduous Rust Treatment 3",
  "JUNE - FOLIAR - Dothistroma Treatment 3",
  "JUNE - FOLIAR - Fruit Tree 4",
  "JUNE - FOLIAR - Fruit Tree 4 Caterpillar",
  "JUNE - FOLIAR - Insects",
  "JUNE - FOLIAR - Juniper Blight 5",
  "JUNE - FOLIAR - Juniper Blight 6",
  "JUNE - FOLIAR - Mites",
  "JUNE - FOLIAR - Needlecast Treatment 3",
  "JUNE - FOLIAR - Noxious Weed Treatment",
  "JUNE - FOLIAR - Scale",
  "JUNE - FOLIAR - Spring Deer Repellent",
  "JUNE - FOLIAR - Summer Deer Repellent",
  "JUNE - FOLIAR - Summer Disease 1",
  "JUNE - FOLIAR - Volutella 5",
  "JUNE - FOLIAR - Volutella 6",
  "JUNE - Organic Tick and Mosquito",
  "JUNE - SOIL CARE - Disease Resistance",
  "JUNE - SOIL CARE - Drought Stress Mitigation",
  "JUNE - SOIL CARE - Foliar Nutrient Analysis",
  "JUNE - SOIL CARE - Iron Booster",
  "JUNE - SOIL CARE - pH Adjustment Decrease",
  "JUNE - SOIL CARE - Stress Reducer",
  "JUNE - SOIL CARE - Tree/Shrub Soil Test",
  "JUNE - SOIL CARE - Watering 1",
  "JUNE - SOIL CARE - Watering 2",
  "JUNE - SOIL SYSTEMIC - Borers",
  "JUNE - SOIL SYSTEMIC - Growth Regulator",
  "JUNE - SOIL SYSTEMIC - Insects/Scale",
  "JUNE - Tick and Mosquito",
  "JUNE - TRUNK INJECTION - Borer",
  "JUNE - TRUNK INJECTION - Caterpillar",
  "JUNE - TRUNK INJECTION - Caterpillar HR",
  "JUNE - TRUNK INJECTION - Disease",
  "JUNE - TRUNK INJECTION - EAB",
  "JUNE - TRUNK INJECTION - Fruit Tree 4",
  "JUNE - TRUNK INJECTION - Insects/Scale",
  "JUNE - TRUNK INJECTION - Mites",
  "LAWN CARE -  August - Aeration",
  "LAWN CARE - April - Chinch Bug Only",
  "LAWN CARE - April - Plus Pre-Emergent",
  "LAWN CARE - April - Soil Test",
  "LAWN CARE - April - Weed Control Only",
  "LAWN CARE - AUGUST - Aeration",
  "LAWN CARE - August - Chinch Bug Only",
  "LAWN CARE - August - Compost",
  "LAWN CARE - August - Disease Treatment",
  "LAWN CARE - August - Grub Control Only",
  "LAWN CARE - AUGUST - Overseeding",
  "LAWN CARE - AUGUST - Overseeding and Aeration",
  "LAWN CARE - August - Plus Carbon",
  "LAWN CARE - August - Soil Test",
  "LAWN CARE - August - Weed Control Only",
  "LAWN CARE - December - Soil Test",
  "LAWN CARE - February - Soil Test",
  "LAWN CARE - January - Soil Test",
  "LAWN CARE - July - Chinch Bug Only",
  "LAWN CARE - July - Disease Treatment",
  "LAWN CARE - July - Grub Control Only",
  "LAWN CARE - July - Nutsedge Control 3",
  "LAWN CARE - July - Nutsedge Control 4",
  "LAWN CARE - July - Plus Carbon",
  "LAWN CARE - July - Soil Test",
  "LAWN CARE - June - Chinch Bug Only",
  "LAWN CARE - June - Disease Treatment",
  "LAWN CARE - June - Nutsedge Control 1",
  "LAWN CARE - June - Nutsedge Control 2",
  "LAWN CARE - June - Plus Grub Control",
  "LAWN CARE - June - Soil Test",
  "LAWN CARE - March - Soil Test",
  "LAWN CARE - May - Chinch Bug Only",
  "LAWN CARE - May - Plus Pre-Emergent",
  "LAWN CARE - May - Soil Test",
  "LAWN CARE - May - Weed Control Only",
  "LAWN CARE - November - Soil Test",
  "LAWN CARE - November - Winterizer",
  "LAWN CARE - October",
  "LAWN CARE - October - Soil Test",
  "LAWN CARE - Overseeding",
  "LAWN CARE - Overseeding (Spring/Summer)",
  "LAWN CARE - Overseeding and Aeration",
  "LAWN CARE - September",
  "LAWN CARE - SEPTEMBER - Aeration",
  "LAWN CARE - SEPTEMBER - Overseeding",
  "LAWN CARE - SEPTEMBER - Overseeding and Aeration",
  "LAWN CARE - September - Soil Test",
  "LAWN CARE - September - Weed Control Only",
  "Light Duty Cabling System Installation",
  "Lightning Protection System",
  "MARCH - BARK DRENCH - Borer/Weevil 1",
  "MARCH - BARK DRENCH - Borer/Weevil 2",
  "MARCH - BARK DRENCH - Disease Treatment",
  "MARCH - FOLIAR - Black Knot 1",
  "MARCH - FOLIAR - Deciduous Disease 1",
  "MARCH - FOLIAR - Disease Treatment 0",
  "MARCH - FOLIAR - Fruit Tree 0",
  "MARCH - FOLIAR - Fruit Tree 1",
  "MARCH - Organic Tick and Mosquito",
  "MARCH - SOIL CARE - Disease Resistance",
  "MARCH - SOIL CARE - Disease Resistance (HR)",
  "MARCH - SOIL CARE - Flower and Growth Booster",
  "MARCH - SOIL CARE - Iron Booster",
  "MARCH - SOIL CARE - Manganese Booster",
  "MARCH - SOIL CARE - pH Adjustment Decrease",
  "MARCH - SOIL CARE - pH Adjustment Increase",
  "MARCH - SOIL CARE - Spring Fertilizer",
  "MARCH - SOIL CARE - Tree/Shrub Soil Test",
  "MARCH - Tick and Mosquito",
  "MAY - BARK DRENCH - Borer/Weevil 4",
  "MAY - BARK DRENCH - Disease Treatment",
  "MAY - BARK DRENCH - EAB",
  "MAY - BARK DRENCH - HWA",
  "MAY - BARK DRENCH - Insect/Scale",
  "MAY - BARK DRENCH - Scale",
  "MAY - CUT STUMP TREATMENT - Herbicide",
  "MAY - FOLIAR - Caterpillar",
  "MAY - FOLIAR - Deciduous Rust Treatment 1",
  "MAY - FOLIAR - Deciduous Rust Treatment 2",
  "MAY - FOLIAR - Dormant Insects/Mites",
  "MAY - FOLIAR - Dothistroma Treatment 1",
  "MAY - FOLIAR - Dothistroma Treatment 2",
  "MAY - FOLIAR - Fruit Tree 3 Caterpillar",
  "MAY - FOLIAR - Insects",
  "MAY - FOLIAR - Juniper Blight 3",
  "MAY - FOLIAR - Juniper Blight 4",
  "MAY - FOLIAR - Mites",
  "MAY - FOLIAR - Needlecast Treatment 1",
  "MAY - FOLIAR - Needlecast Treatment 2",
  "MAY - FOLIAR - Noxious Weed Treatment",
  "MAY - FOLIAR - Scale",
  "MAY - FOLIAR - Spring Deer Repellent",
  "MAY - FOLIAR - Spruce Rust Treatment 2",
  "MAY - FOLIAR - Spruce Rust Treatment 3",
  "MAY - FOLIAR - Volutella 3",
  "MAY - FOLIAR - Volutella 4",
  "MAY - Organic Tick and Mosquito",
  "MAY - SOIL CARE - Disease Resistance",
  "MAY - SOIL CARE - Foliar Nutrient Analysis",
  "MAY - SOIL CARE - New Planting/Transplant Therapy",
  "MAY - SOIL CARE - Organic Matter Boost",
  "MAY - SOIL CARE - pH Adjustment Decrease",
  "MAY - SOIL CARE - Phosphorus Booster",
  "MAY - SOIL CARE - Stress Reducer",
  "MAY - SOIL CARE - Tree/Shrub Soil Test",
  "MAY - SOIL SYSTEMIC - Borers",
  "MAY - SOIL SYSTEMIC - Disease Immunity 3",
  "MAY - SOIL SYSTEMIC - Growth Regulator",
  "MAY - SOIL SYSTEMIC - Insects/Scale",
  "MAY - Tick and Mosquito",
  "MAY - TRUNK INJECTION - Borer",
  "MAY - TRUNK INJECTION - Caterpillar",
  "MAY - TRUNK INJECTION - Caterpillar HR",
  "MAY - TRUNK INJECTION - Disease",
  "MAY - TRUNK INJECTION - EAB",
  "MAY - TRUNK INJECTION - Fruit Tree 3",
  "MAY - TRUNK INJECTION - Insects/Scale",
  "MAY - TRUNK INJECTION - Mites",
  "MAY - TRUNK INJECTION - Nutrients",
  "NOVEMBER - CUT STUMP TREATMENT - Herbicide",
  "NOVEMBER - FOLIAR - Deciduous Deer Repellent 3",
  "NOVEMBER - FOLIAR - Evergreen Deer Repellent 3",
  "NOVEMBER - Organic Tick and Mosquito",
  "NOVEMBER - SOIL CARE - Tree/Shrub Soil Test",
  "NOVEMBER - Tick and Mosquito",
  "NYSDEC",
  "OCTOBER - BARK DRENCH - Disease Treatment",
  "OCTOBER - BARK DRENCH - HWA",
  "OCTOBER - BARK DRENCH - Insect/Scale",
  "OCTOBER - CUT STUMP TREATMENT - Herbicide",
  "OCTOBER - FOLIAR - Beech Leaf 5",
  "OCTOBER - FOLIAR - Deciduous Deer Repellent 1",
  "OCTOBER - FOLIAR - Deciduous Deer Repellent 2",
  "OCTOBER - FOLIAR - Disease Treatment 10",
  "OCTOBER - FOLIAR - Disease Treatment 9",
  "OCTOBER - FOLIAR - Dormant Insects/Mites",
  "OCTOBER - FOLIAR - Evergreen Deer Repellent 1",
  "OCTOBER - FOLIAR - Evergreen Deer Repellent 2",
  "OCTOBER - FOLIAR - Fruit Tree 8",
  "OCTOBER - FOLIAR - Fruit Tree 9",
  "OCTOBER - FOLIAR - Noxious Weed Treatment",
  "OCTOBER - FOLIAR - Scale",
  "OCTOBER - Organic Tick and Mosquito",
  "OCTOBER - SOIL CARE - Disease Resistance",
  "OCTOBER - SOIL CARE - Fertilization",
  "OCTOBER - SOIL CARE - Iron Booster",
  "OCTOBER - SOIL CARE - Manganese Booster",
  "OCTOBER - SOIL CARE - pH Adjustment Decrease",
  "OCTOBER - SOIL CARE - pH Adjustment Increase",
  "OCTOBER - SOIL CARE - Phosphorus Booster",
  "OCTOBER - SOIL CARE - Post Infestation",
  "OCTOBER - SOIL CARE - Stress Reducer",
  "OCTOBER - SOIL CARE - Tree/Shrub Soil Test",
  "OCTOBER - SOIL SYSTEMIC - Borers",
  "OCTOBER - SOIL SYSTEMIC - Growth Regulator",
  "OCTOBER - SOIL SYSTEMIC - Insects/Scale",
  "OCTOBER - Tick and Mosquito",
  "OCTOBER - TRUNK INJECTION - Borer",
  "OCTOBER - TRUNK INJECTION - Caterpillar",
  "OCTOBER - TRUNK INJECTION - Disease",
  "OCTOBER - TRUNK INJECTION - EAB",
  "OCTOBER - TRUNK INJECTION - Insects/Scale",
  "Orchard Style Pruning",
  "ORGANIC LAWN CARE - April",
  "ORGANIC LAWN CARE - August",
  "ORGANIC LAWN CARE - July",
  "ORGANIC LAWN CARE - June",
  "ORGANIC LAWN CARE - May",
  "ORGANIC LAWN CARE - October",
  "ORGANIC LAWN CARE - September",
  "PESTICIDE FREE LAWN CARE - April",
  "PESTICIDE FREE LAWN CARE - AUGUST - Pelletized Compost",
  "PESTICIDE FREE LAWN CARE - August Plus Carbon",
  "PESTICIDE FREE LAWN CARE - July Plus Carbon",
  "PESTICIDE FREE LAWN CARE - June",
  "PESTICIDE FREE LAWN CARE - May",
  "PESTICIDE FREE LAWN CARE - October",
  "PESTICIDE FREE LAWN CARE - September",
  "Rejuvenation Pruning",
  "Restoration Pruning",
  "Risk Reduction Pruning",
  "ROOT THERAPY - Exploratory Trenching",
  "ROOT THERAPY - Radial Trenching",
  "ROOT THERAPY - Root Barrier Installation",
  "ROOT THERAPY - Root Collar Excavation",
  "ROOT THERAPY - Root Pruning",
  "ROOT THERAPY - Root Zone Invigoration",
  "SEPTEMBER - BARK DRENCH - Disease Treatment",
  "SEPTEMBER - BARK DRENCH - EAB",
  "SEPTEMBER - BARK DRENCH - HWA",
  "SEPTEMBER - BARK DRENCH - Insect/Scale",
  "SEPTEMBER - BARK DRENCH - Scale",
  "SEPTEMBER - CUT STUMP TREATMENT - Herbicide",
  "SEPTEMBER - FOLIAR - Beech Leaf 3",
  "SEPTEMBER - FOLIAR - Beech Leaf 4",
  "SEPTEMBER - FOLIAR - Caterpillar",
  "SEPTEMBER - FOLIAR - Cedar Rust Treatment 3",
  "SEPTEMBER - FOLIAR - Dormant Insects/Mites",
  "SEPTEMBER - FOLIAR - Fall Deer Repellent",
  "SEPTEMBER - FOLIAR - Fruit Tree 7",
  "SEPTEMBER - FOLIAR - Insects",
  "SEPTEMBER - FOLIAR - Juniper Blight 11",
  "SEPTEMBER - FOLIAR - Juniper Blight 12",
  "SEPTEMBER - FOLIAR - Mites",
  "SEPTEMBER - FOLIAR - Needlecast Treatment 4",
  "SEPTEMBER - FOLIAR - Noxious Weed Treatment",
  "SEPTEMBER - FOLIAR - Scale",
  "SEPTEMBER - Organic Tick and Mosquito",
  "SEPTEMBER - SOIL CARE - Disease Resistance",
  "SEPTEMBER - SOIL CARE - Drought Stress Mitigation",
  "SEPTEMBER - SOIL CARE - Fertilization",
  "SEPTEMBER - SOIL CARE - Foliar Nutrient Analysis",
  "SEPTEMBER - SOIL CARE - pH Adjustment Decrease",
  "SEPTEMBER - SOIL CARE - Phosphorus Booster",
  "SEPTEMBER - SOIL CARE - Post Infestation",
  "SEPTEMBER - SOIL CARE - Post Pruning",
  "SEPTEMBER - SOIL CARE - Stress Reducer",
  "SEPTEMBER - SOIL CARE - Tree/Shrub Soil Test",
  "SEPTEMBER - SOIL CARE - Watering 7",
  "SEPTEMBER - SOIL CARE - Watering 8",
  "SEPTEMBER - SOIL SYSTEMIC - Borers",
  "SEPTEMBER - SOIL SYSTEMIC - Growth Regulator",
  "SEPTEMBER - SOIL SYSTEMIC - Insects/Scale",
  "SEPTEMBER - Tick and Mosquito",
  "SEPTEMBER - TRUNK INJECTION - Borer",
  "SEPTEMBER - TRUNK INJECTION - Caterpillar",
  "SEPTEMBER - TRUNK INJECTION - Caterpillar HR",
  "SEPTEMBER - TRUNK INJECTION - Disease",
  "SEPTEMBER - TRUNK INJECTION - EAB",
  "SEPTEMBER - TRUNK INJECTION - Insects/Scale",
  "SEPTEMBER - TRUNK INJECTION - Mites",
  "SEPTEMBER - TRUNK INJECTION - Nutrients HR",
  "SEPTEMBER - TRUNK PAINTING - Deer Repellent",
  "Shrub Take Down",
  "Size and Shape Hand Pruning",
  "Size and Shape Shearing",
  "Soil and Seed Lawn Repair",
  "Steel Cabling System Installation",
  "Structural Improvement Pruning",
  "Stump Grinding",
  "Tree Take Down (Brush removal + Leaving Wood)",
  "Tree Take Down (With only brush removal)",
  "Tree Take Down (With wood removal)",
  "Tree Take Down (Without wood removal)",
  "View Improvement Pruning",
  "VISUAL CABLE REINSPECTION",
  "Wildlife Habitat Pruning"
];

// Per-JOB tags (not per-line-item) — equipment, crew size, access/site conditions,
// scheduling flags, season, and staff markers applied once to the whole job in
// SingleOps. Same names and colour groups as SingleOps' own tag list, in its
// order, so the tap-to-select picker reads like the screen it mirrors.
export const SINGLEOPS_JOB_TAG_GROUPS = {
  "crew": "Crew size",
  "02": "Access",
  "02r": "Required",
  "03": "Equipment",
  "04": "Utility lines",
  "05": "Site conditions",
  "06": "Gear",
  "07u": "Urgent",
  "07": "Scheduling",
  "07s": "Stumps",
  "08": "Season",
  "09": "On site",
  "10c": "Call back",
  "10b": "Billing",
  "phc": "PHC",
  "adj": "Adjust",
  "staff": "Staff"
};
// Dot colour per group (SingleOps' tag colours).
export const SINGLEOPS_JOB_TAG_COLORS = {
  "crew": "#ff1f8f",
  "02": "#33cc33",
  "02r": "#10e0a0",
  "03": "#a0522d",
  "04": "#ffe600",
  "05": "#ff4a12",
  "06": "#1f9e1f",
  "07u": "#ff38e0",
  "07": "#9a00d6",
  "07s": "#880088",
  "08": "#9c9c1c",
  "09": "#1f3dff",
  "10c": "#f07070",
  "10b": "#b0605a",
  "phc": "#7090b0",
  "adj": "#ffffff",
  "staff": "#0a8a8a"
};
export const SINGLEOPS_JOB_TAGS = [
  {
    "tag": "#2 PERSON",
    "group": "crew"
  },
  {
    "tag": "#3 PERSON",
    "group": "crew"
  },
  {
    "tag": "#4 PERSON",
    "group": "crew"
  },
  {
    "tag": "02 BUCKET",
    "group": "02"
  },
  {
    "tag": "02 CLIMBABLE",
    "group": "02"
  },
  {
    "tag": "02 CLIMBING",
    "group": "02"
  },
  {
    "tag": "02 GROUND",
    "group": "02"
  },
  {
    "tag": "02 LIFT REGULAR",
    "group": "02"
  },
  {
    "tag": "02 LIFT TALL!",
    "group": "02"
  },
  {
    "tag": "02 REQUIRED",
    "group": "02r"
  },
  {
    "tag": "03 AVANT",
    "group": "03"
  },
  {
    "tag": "03 AVANT_BIG",
    "group": "03"
  },
  {
    "tag": "03 BIG CHIP",
    "group": "03"
  },
  {
    "tag": "03 CRANE",
    "group": "03"
  },
  {
    "tag": "03 WOOD TRUCK",
    "group": "03"
  },
  {
    "tag": "04 LINE DROP",
    "group": "04"
  },
  {
    "tag": "04 PRIMARY",
    "group": "04"
  },
  {
    "tag": "04 SECONDARY",
    "group": "04"
  },
  {
    "tag": "04 SERVICE",
    "group": "04"
  },
  {
    "tag": "05 HELICOPTER",
    "group": "05"
  },
  {
    "tag": "05 IRRIGATION",
    "group": "05"
  },
  {
    "tag": "05 LIGHTING",
    "group": "05"
  },
  {
    "tag": "05 PARKING",
    "group": "05"
  },
  {
    "tag": "05 POISON IVY",
    "group": "05"
  },
  {
    "tag": "05 SEPTIC",
    "group": "05"
  },
  {
    "tag": "05 TRAFFIC",
    "group": "05"
  },
  {
    "tag": "06 BIG SAW (880)",
    "group": "06"
  },
  {
    "tag": "06 CABLE",
    "group": "06"
  },
  {
    "tag": "06 EXTRA LADDER",
    "group": "06"
  },
  {
    "tag": "06 EXTRA MATS",
    "group": "06"
  },
  {
    "tag": "06 GRCS",
    "group": "06"
  },
  {
    "tag": "06 SANITIZE",
    "group": "06"
  },
  {
    "tag": "06 SHEARS",
    "group": "06"
  },
  {
    "tag": "06 WRAPTOR",
    "group": "06"
  },
  {
    "tag": "07 **EMERGENCY**",
    "group": "07u"
  },
  {
    "tag": "07 **PRIORITY**",
    "group": "07u"
  },
  {
    "tag": "07 *PARTIAL*",
    "group": "07u"
  },
  {
    "tag": "07 *STORM*",
    "group": "07u"
  },
  {
    "tag": "07 ADJACENT",
    "group": "07"
  },
  {
    "tag": "07 CHECK NOTES",
    "group": "07"
  },
  {
    "tag": "07 DRY/FROZEN",
    "group": "07"
  },
  {
    "tag": "07 EOD",
    "group": "07"
  },
  {
    "tag": "07 Extra Notice",
    "group": "07"
  },
  {
    "tag": "07 MIDDAY DUMP",
    "group": "07"
  },
  {
    "tag": "07 PREVIEW",
    "group": "07"
  },
  {
    "tag": "07 SCHEDULE (Date)",
    "group": "07"
  },
  {
    "tag": "07 SCHEDULE (Day)",
    "group": "07"
  },
  {
    "tag": "07 STUMP CLEANUP",
    "group": "07s"
  },
  {
    "tag": "07 STUMPS",
    "group": "07s"
  },
  {
    "tag": "08 FALL",
    "group": "08"
  },
  {
    "tag": "08 OAK",
    "group": "08"
  },
  {
    "tag": "08 OAK 2027",
    "group": "08"
  },
  {
    "tag": "08 SPRING",
    "group": "08"
  },
  {
    "tag": "08 SUMMER",
    "group": "08"
  },
  {
    "tag": "08 WINTER",
    "group": "08"
  },
  {
    "tag": "09 APPT. SCHEDULED",
    "group": "09"
  },
  {
    "tag": "09 MUST BE HOME",
    "group": "09"
  },
  {
    "tag": "09 NEIGHBOR PERMISSION",
    "group": "09"
  },
  {
    "tag": "09 OBSTACLE",
    "group": "09"
  },
  {
    "tag": "09 PAPER INVOICE",
    "group": "09"
  },
  {
    "tag": "09 PET WASTE",
    "group": "09"
  },
  {
    "tag": "09 SHORT",
    "group": "09"
  },
  {
    "tag": "10 *CALL BACK*",
    "group": "10c"
  },
  {
    "tag": "10 OLD RATE",
    "group": "10b"
  },
  {
    "tag": "99 PHC 2027",
    "group": "phc"
  },
  {
    "tag": "99 PHC 2028",
    "group": "phc"
  },
  {
    "tag": "ADJUST",
    "group": "adj"
  },
  {
    "tag": "Liz",
    "group": "staff"
  },
  {
    "tag": "Max",
    "group": "staff"
  },
  {
    "tag": "Sarah - Off",
    "group": "staff"
  },
  {
    "tag": "Sarah - On",
    "group": "staff"
  }
];
/** Colour for a tag name (falls back to a neutral grey for tags no longer in the list). */
export function jobTagColor(tag) {
  const t = SINGLEOPS_JOB_TAGS.find(x => x.tag === tag);
  return (t && SINGLEOPS_JOB_TAG_COLORS[t.group]) || "#8e9bb7";
}


// Proposal templates, picked per visit in the onsite card's TEMPLATE section.
// Grouped GTC (general tree care) / PHC (plant health care) / LC (lawn care).
export const SINGLEOPS_TEMPLATES = {
  GTC: [
    "01GTC:RMVL",
    "01GTC:RMVL Existing Debris",
    "01GTC:RMVL Without Wood",
    "01GTC:RMVL/GRND",
    "01GTC:RMVL/GRND/DEBRIS",
    "01GTC:RMVL/GRND/DEBRIS/SEED",
    "01GTC:Stump300",
    "01GTC:Stump50",
    "02GTC:Clearance",
    "02GTC:Rejuvination",
    "02GTC:Restoration",
    "02GTC:Risk",
    "02GTC:Shape",
    "02GTC:Shear",
    "02GTC:Structural",
    "03GTC:Emergency Service",
    "03GTC:HMI",
    "03GTC:Priority Service",
  ],
  PHC: [
    "PHC - Blank",
    "PHC - Boxwood4",
    "PHC - BTM4",
    "PHC - Canker",
    "PHC - Disease3",
    "PHC - Needlecast3",
    "TICK + MOSQUITO - MARCH - NOV",
    "TICK + MOSQUITO - MAY - SEPTEMBER",
  ],
  LC: [
    "LC 6 + A&C",
    "LC Pesticide Free",
  ],
};

/** SingleOps' global search for a job number — opens straight onto the job. */
export const singleOpsJobUrl = (jn) =>
  `https://app.singleops.com/search/full_global_search?search_string=${encodeURIComponent(String(jn || "").trim())}`;
