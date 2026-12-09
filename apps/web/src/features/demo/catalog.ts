export type DemoStatus = "active" | "inactive";
export type ContainerType = "20GP" | "40DC" | "40HC";
export type AllocationStatus = "reserved" | "confirmed" | "released" | "cancelled";

export type DemoCarrier = {
  id: string;
  code: string;
  name: string;
  scac: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: DemoStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type DemoParty = {
  id: string;
  code: string;
  companyName: string;
  taxId: string | null;
  afdsCustomerCode: string | null;
  address: string;
  subDistrict: string;
  district: string;
  province: string;
  postalCode: string;
  country: string;
  phone: string | null;
  email: string | null;
  status: DemoStatus;
  version: number;
};

export type DemoContact = {
  id: string;
  parentType: "customer" | "shipper" | "consignee";
  parentId: string;
  contactName: string;
  position: string | null;
  department: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  notes: string | null;
  status: DemoStatus;
  version: number;
};

export type DemoDestination = {
  id: string;
  code: string;
  name: string;
  country: string;
  portCode: string | null;
  portName: string | null;
  status: DemoStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type DemoVessel = {
  id: string;
  code: string;
  name: string;
  carrier: { id: string; code: string; name: string; status: DemoStatus };
  status: DemoStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type DemoVoyage = {
  id: string;
  voyageNumber: string;
  vessel: DemoVessel;
  etd: string | null;
  eta: string | null;
  status: DemoStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type DemoQuantity = {
  containerType: ContainerType;
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

export type DemoPool = {
  id: string;
  carrierId: string;
  carrierCode: string;
  carrierName: string;
  destinationId: string;
  destinationCode: string;
  destinationName: string;
  month: string;
  version: number;
  quantities: DemoQuantity[];
  createdAt: string;
  updatedAt: string;
};

export type DemoAllocation = {
  id: string;
  spareBookingId: string;
  voyageId: string;
  voyageNumber: string;
  etd: string | null;
  actualBookingId: string | null;
  containerType: ContainerType;
  quantity: number;
  status: AllocationStatus;
};

export type DemoSpareBooking = {
  id: string;
  reference: string;
  monthlyPoolId: string;
  destinationId: string;
  destinationCode: string;
  destinationName: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  allocations: DemoAllocation[];
};

export type DemoActualBooking = {
  id: string;
  reference: string;
  containerType: ContainerType;
  quantity: number;
  status: "active" | "cancelled";
  version: number;
  cancellationKind: "reduction" | "system_cascade" | null;
  cancelReason: string | null;
  initiatedByActualBookingId: string | null;
  allocationId: string | null;
  createdAt: string;
  reductions: Array<{
    id: string;
    previousQuantity: number;
    newQuantity: number;
    returnedQuantity: number;
    reason: string;
    reasonKind: "reduction" | "cancellation";
    actorUserId: string;
    reducedAt: string;
  }>;
};

export type DemoFreightBooking = {
  id: string;
  bookingNumber: string;
  status: "draft" | "cancelled";
  version: number;
  customerId: string;
  customerCode: string;
  customerCompanyName: string;
  voyageId: string;
  voyageNumber: string;
  vesselName: string;
  etd: string | null;
  shipperId: string | null;
  shipperCode: string | null;
  shipperCompanyName: string | null;
  consigneeId: string | null;
  consigneeCode: string | null;
  consigneeCompanyName: string | null;
  customerContactId: string | null;
  customerContactName: string | null;
  customerContactEmail: string | null;
  customerContactPhone: string | null;
  shipperContactId: string | null;
  shipperContactName: string | null;
  shipperContactEmail: string | null;
  shipperContactPhone: string | null;
  consigneeContactId: string | null;
  consigneeContactName: string | null;
  consigneeContactEmail: string | null;
  consigneeContactPhone: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DemoTask = {
  id: string;
  bookingId: string;
  taskType: "si" | "vgm" | "bl";
  status: "pending" | "completed" | "cancelled";
  version: number;
  completedOn: string | null;
  documentNumber: string | null;
  remarks: string | null;
};

export type DemoCutoff = {
  id: string;
  voyageId: string;
  cutoffType: "cy" | "si_esi" | "vgm";
  cutoffAt: string;
  version: number;
  updatedAt: string;
};

export type DemoFieldHistory = {
  id: string;
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
  reason: string;
  actorUserId: string;
  createdAt: string;
  source?: string;
};

export type DemoEventHistory = {
  id: string;
  event: string;
  containerType?: ContainerType;
  quantity: number;
  reason: string | null;
  createdAt: string;
};

export type SummaryItem = { label: string; value: number | string };

const ACTOR = {
  malee: "Malee Siri",
  anan: "Anan Wongsawat",
  pim: "Pimchanok Dee",
} as const;

function demoId(n: number): string {
  return `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
}

function hoursBefore(iso: string, hours: number): string {
  return new Date(new Date(iso).getTime() - hours * 60 * 60 * 1000).toISOString();
}

const carrier = (
  n: number,
  code: string,
  name: string,
  scac: string | null,
  status: DemoStatus = "active",
): DemoCarrier => ({
  id: demoId(n),
  code,
  name,
  scac,
  contactName: status === "active" ? "Line desk" : null,
  email: status === "active" ? "desk@example.com" : null,
  phone: status === "active" ? "+66-2-000-2000" : null,
  address: "Bangkok office, fictional",
  status,
  version: 1,
  createdAt: "2026-11-02T02:00:00.000Z",
  updatedAt: "2026-12-01T02:00:00.000Z",
});

export const demoCarriers: DemoCarrier[] = [
  carrier(1, "EGLV", "Evergreen", "EGLV"),
  carrier(2, "ONE", "ONE", "ONEY"),
  carrier(3, "HMM", "HMM", "HDMU"),
  carrier(4, "COSU", "COSCO", "COSU"),
  carrier(5, "YMLU", "Yang Ming", "YMLU"),
  carrier(6, "WHLC", "Wan Hai", "WHLC"),
  carrier(7, "PIL", "PIL", "PABV"),
  carrier(8, "BANCH", "Blue Anchor Line", null, "inactive"),
];

const party = (
  n: number,
  code: string,
  companyName: string,
  country: string,
  province: string,
  status: DemoStatus = "active",
  afds: string | null = null,
): DemoParty => ({
  id: demoId(n),
  code,
  companyName,
  taxId: `010555${String(n).padStart(7, "0")}`,
  afdsCustomerCode: afds,
  address: "88 Demo Road",
  subDistrict: country === "TH" ? "Khlong Toei" : "Central",
  district: country === "TH" ? "Khlong Toei" : "Central",
  province,
  postalCode: country === "TH" ? "10110" : "018956",
  country,
  phone: "+66-2-000-1100",
  email: "office@example.com",
  status,
  version: 1,
});

export const demoCustomers: DemoParty[] = [
  party(401, "CUS-000101", "Siam Global Trading Co., Ltd.", "TH", "Bangkok", "active", "AFDS-C-0101"),
  party(402, "CUS-000102", "Pacific Industrial Supply Co., Ltd.", "TH", "Bangkok", "active", "AFDS-C-0102"),
  party(403, "CUS-000103", "Eastern Star Logistics Co., Ltd.", "TH", "Chonburi", "active", "AFDS-C-0103"),
  party(404, "CUS-000104", "Chao Phraya Commodities Co., Ltd.", "TH", "Bangkok", "active", "AFDS-C-0104"),
  party(405, "CUS-000105", "Mekong Packaging Co., Ltd.", "TH", "Samut Prakan", "active", "AFDS-C-0105"),
  party(406, "CUS-000106", "Andaman Food Export Co., Ltd.", "TH", "Phuket", "active", "AFDS-C-0106"),
  party(407, "CUS-000107", "Lanna Textile Co., Ltd.", "TH", "Chiang Mai", "active", "AFDS-C-0107"),
  party(408, "CUS-000108", "Gulf Chemical Trading Co., Ltd.", "TH", "Rayong", "inactive", "AFDS-C-0108"),
  party(409, "CUS-000109", "River City Hardware Co., Ltd.", "TH", "Bangkok", "active", "AFDS-C-0109"),
  party(410, "CUS-000110", "Southern Frozen Foods Co., Ltd.", "TH", "Songkhla", "active", "AFDS-C-0110"),
  party(411, "CUS-000111", "Central Polymer Trade Co., Ltd.", "TH", "Samut Prakan", "active", "AFDS-C-0111"),
  party(412, "CUS-000112", "Ayutthaya Ceramic Co., Ltd.", "TH", "Phra Nakhon Si Ayutthaya", "active", "AFDS-C-0112"),
  party(413, "CUS-000113", "Isan Grain Export Co., Ltd.", "TH", "Khon Kaen", "active", "AFDS-C-0113"),
  party(414, "CUS-000114", "Phuket Marine Supply Co., Ltd.", "TH", "Phuket", "active", "AFDS-C-0114"),
  party(415, "CUS-000115", "Dormant Metals Co., Ltd.", "TH", "Bangkok", "inactive", "AFDS-C-0115"),
  party(416, "CUS-000116", "Korat Construction Supply Co., Ltd.", "TH", "Nakhon Ratchasima", "active", "AFDS-C-0116"),
  party(417, "CUS-000117", "Trat Rubber Export Co., Ltd.", "TH", "Trat", "active", "AFDS-C-0117"),
  party(418, "CUS-000118", "Hua Hin Resort Supply Co., Ltd.", "TH", "Prachuap Khiri Khan", "active", "AFDS-C-0118"),
  party(419, "CUS-000119", "Udon Agri Trade Co., Ltd.", "TH", "Udon Thani", "active", "AFDS-C-0119"),
  party(420, "CUS-000120", "Pattaya Marine Parts Co., Ltd.", "TH", "Chonburi", "active", "AFDS-C-0120"),
  party(421, "CUS-000121", "Chiang Rai Tea Export Co., Ltd.", "TH", "Chiang Rai", "active", "AFDS-C-0121"),
  party(422, "CUS-000122", "Kanchanaburi Sugar Co., Ltd.", "TH", "Kanchanaburi", "active", "AFDS-C-0122"),
  party(423, "CUS-000123", "Hat Yai Packaging Co., Ltd.", "TH", "Songkhla", "active", "AFDS-C-0123"),
  party(424, "CUS-000124", "Saraburi Cement Trade Co., Ltd.", "TH", "Saraburi", "active", "AFDS-C-0124"),
  party(425, "CUS-000125", "Quiet Ledger Co., Ltd.", "TH", "Bangkok", "inactive", "AFDS-C-0125"),
];

export const demoShippers: DemoParty[] = [
  party(501, "SHP-000201", "Bangkok Industrial Materials Co., Ltd.", "TH", "Bangkok"),
  party(502, "SHP-000202", "Eastern Manufacturing Co., Ltd.", "TH", "Rayong"),
  party(503, "SHP-000203", "Siam Polymer Works Co., Ltd.", "TH", "Samut Prakan"),
  party(504, "SHP-000204", "Northern Rice Mill Co., Ltd.", "TH", "Phitsanulok"),
  party(505, "SHP-000205", "Harbor Steel Fabrication Co., Ltd.", "TH", "Chonburi"),
  party(506, "SHP-000206", "Closed Plant Co., Ltd.", "TH", "Bangkok", "inactive"),
  party(507, "SHP-000207", "Rayong Chemical Pack Co., Ltd.", "TH", "Rayong"),
  party(508, "SHP-000208", "Chonburi Auto Parts Co., Ltd.", "TH", "Chonburi"),
  party(509, "SHP-000209", "Lampang Ceramic Works Co., Ltd.", "TH", "Lampang"),
  party(510, "SHP-000210", "Samut Sakhon Cold Store Co., Ltd.", "TH", "Samut Sakhon"),
  party(511, "SHP-000211", "Ayutthaya Rice Cooperative Co., Ltd.", "TH", "Phra Nakhon Si Ayutthaya"),
  party(512, "SHP-000212", "Idle Warehouse Co., Ltd.", "TH", "Bangkok", "inactive"),
  party(513, "SHP-000213", "Nakhon Pathom Dairy Pack Co., Ltd.", "TH", "Nakhon Pathom"),
  party(514, "SHP-000214", "Ratchaburi Paper Mill Co., Ltd.", "TH", "Ratchaburi"),
  party(515, "SHP-000215", "Prachinburi Furniture Co., Ltd.", "TH", "Prachinburi"),
  party(516, "SHP-000216", "Surat Thani Rubber Co., Ltd.", "TH", "Surat Thani"),
  party(517, "SHP-000217", "Khon Kaen Feed Mill Co., Ltd.", "TH", "Khon Kaen"),
  party(518, "SHP-000218", "Lopburi Stone Works Co., Ltd.", "TH", "Lopburi"),
  party(519, "SHP-000219", "Nakhon Si Garment Co., Ltd.", "TH", "Nakhon Si Thammarat"),
  party(520, "SHP-000220", "Rayong Plastic Film Co., Ltd.", "TH", "Rayong"),
  party(521, "SHP-000221", "Chachoengsao Electronics Co., Ltd.", "TH", "Chachoengsao"),
  party(522, "SHP-000222", "Phitsanulok Furniture Co., Ltd.", "TH", "Phitsanulok"),
  party(523, "SHP-000223", "Samut Prakan Cable Co., Ltd.", "TH", "Samut Prakan"),
  party(524, "SHP-000224", "Retired Mill Co., Ltd.", "TH", "Bangkok", "inactive"),
];

export const demoConsignees: DemoParty[] = [
  party(601, "CNE-000301", "Pacific Distribution Pte. Ltd.", "SG", "Singapore"),
  party(602, "CNE-000302", "Global Machinery Trading Pte. Ltd.", "SG", "Singapore"),
  party(603, "CNE-000303", "Port Klang Wholesale Sdn. Bhd.", "MY", "Selangor"),
  party(604, "CNE-000304", "Saigon Retail Import Co., Ltd.", "VN", "Ho Chi Minh City"),
  party(605, "CNE-000305", "Jakarta Parts Center PT", "ID", "Jakarta"),
  party(606, "CNE-000306", "Closed Buyer Ltd.", "SG", "Singapore", "inactive"),
  party(607, "CNE-000307", "Penang Distribution Sdn. Bhd.", "MY", "Penang"),
  party(608, "CNE-000308", "Haiphong Equipment Import Co., Ltd.", "VN", "Haiphong"),
  party(609, "CNE-000309", "Surabaya Industrial Supply PT", "ID", "Surabaya"),
  party(610, "CNE-000310", "Cebu Wholesale Trading Inc.", "PH", "Cebu"),
  party(611, "CNE-000311", "Singapore Cold Chain Pte. Ltd.", "SG", "Singapore"),
  party(612, "CNE-000312", "Dormant Buyer Pte. Ltd.", "SG", "Singapore", "inactive"),
  party(613, "CNE-000313", "Manila Retail Link Inc.", "PH", "Manila"),
  party(614, "CNE-000314", "Johor Machinery Sdn. Bhd.", "MY", "Johor"),
  party(615, "CNE-000315", "Da Nang Import House Co., Ltd.", "VN", "Da Nang"),
  party(616, "CNE-000316", "Medan Commodity PT", "ID", "Medan"),
  party(617, "CNE-000317", "Yangon General Trading Co., Ltd.", "MM", "Yangon"),
  party(618, "CNE-000318", "Phnom Penh Wholesale Co., Ltd.", "KH", "Phnom Penh"),
  party(619, "CNE-000319", "Kota Kinabalu Supply Sdn. Bhd.", "MY", "Sabah"),
  party(620, "CNE-000320", "Vientiane Hardware Co., Ltd.", "LA", "Vientiane"),
  party(621, "CNE-000321", "Batam Parts PT", "ID", "Batam"),
  party(622, "CNE-000322", "Clark Logistics Inc.", "PH", "Pampanga"),
  party(623, "CNE-000323", "Singapore Spare Parts Pte. Ltd.", "SG", "Singapore"),
  party(624, "CNE-000324", "Dormant Consignee Pte. Ltd.", "SG", "Singapore", "inactive"),
];

const contact = (
  n: number,
  parentType: DemoContact["parentType"],
  parentId: string,
  contactName: string,
  email: string,
  status: DemoStatus = "active",
  position = "Documentation",
): DemoContact => ({
  id: demoId(n),
  parentType,
  parentId,
  contactName,
  position,
  department: "Operations",
  phone: "+66-2-000-3100",
  mobile: "+66-8-0000-3100",
  email,
  notes: null,
  status,
  version: 1,
});

export const demoContacts: DemoContact[] = [
  contact(701, "customer", demoId(401), "Kanya Preecha", "kanya.preecha@example.com"),
  contact(702, "customer", demoId(401), "Wichai Somchai", "wichai.somchai@example.com"),
  contact(703, "customer", demoId(402), "Nicha Boonmee", "nicha.boonmee@example.com"),
  contact(704, "customer", demoId(403), "Arun Srisuk", "arun.srisuk@example.com"),
  contact(705, "customer", demoId(404), "Ploy Rattana", "ploy.rattana@example.com"),
  contact(706, "customer", demoId(405), "Somsak Dee", "somsak.dee@example.com"),
  contact(707, "shipper", demoId(501), "Malee Factory", "malee.factory@example.com"),
  contact(708, "shipper", demoId(502), "Chai Plant", "chai.plant@example.com"),
  contact(709, "shipper", demoId(503), "Orn Polymer", "orn.polymer@example.com"),
  contact(710, "consignee", demoId(601), "Wei Tan", "wei.tan@example.com"),
  contact(711, "consignee", demoId(602), "Aisha Rahman", "aisha.rahman@example.com"),
  contact(712, "consignee", demoId(603), "Farid Osman", "farid.osman@example.com", "inactive"),
  contact(713, "customer", demoId(409), "Siri Hardware", "siri.hardware@example.com", "active", "Export coordinator"),
  contact(714, "customer", demoId(410), "Nok Frozen", "nok.frozen@example.com", "active", "Booking desk"),
  contact(715, "customer", demoId(411), "Tara Polymer", "tara.polymer@example.com", "active", "Documentation"),
  contact(716, "customer", demoId(412), "Manop Ceramic", "manop.ceramic@example.com", "active", "Sales"),
  contact(717, "customer", demoId(413), "Dao Grain", "dao.grain@example.com", "active", "Export coordinator"),
  contact(718, "shipper", demoId(507), "Lek Chemical", "lek.chemical@example.com", "active", "Plant manager"),
  contact(719, "shipper", demoId(508), "Win Auto", "win.auto@example.com", "active", "Shipping clerk"),
  contact(720, "shipper", demoId(509), "Pim Ceramic", "pim.ceramic@example.com", "active", "Documentation"),
  contact(721, "shipper", demoId(510), "Ice Coldstore", "ice.coldstore@example.com", "active", "Warehouse"),
  contact(722, "consignee", demoId(607), "Amir Penang", "amir.penang@example.com", "active", "Import desk"),
  contact(723, "consignee", demoId(608), "Lan Haiphong", "lan.haiphong@example.com", "active", "Import desk"),
  contact(724, "consignee", demoId(609), "Budi Surabaya", "budi.surabaya@example.com", "active", "Receiving"),
  contact(725, "consignee", demoId(611), "Mei Coldchain", "mei.coldchain@example.com", "active", "Operations"),
  contact(726, "customer", demoId(416), "Nat Korat", "nat.korat@example.com", "active", "Purchasing"),
  contact(727, "customer", demoId(417), "Bee Trat", "bee.trat@example.com", "active", "Export coordinator"),
  contact(728, "customer", demoId(418), "Palm Hua Hin", "palm.huahin@example.com", "active", "Booking desk"),
  contact(729, "customer", demoId(419), "Ton Udon", "ton.udon@example.com", "active", "Documentation"),
  contact(730, "customer", demoId(420), "Golf Pattaya", "golf.pattaya@example.com", "active", "Operations"),
  contact(731, "customer", demoId(421), "Fern Chiang Rai", "fern.chiangrai@example.com", "active", "Sales"),
  contact(732, "customer", demoId(406), "Mook Andaman", "mook.andaman@example.com", "active", "Export coordinator"),
  contact(733, "customer", demoId(407), "Keng Lanna", "keng.lanna@example.com", "inactive", "Documentation"),
  contact(734, "shipper", demoId(513), "Dao Dairy", "dao.dairy@example.com", "active", "Plant manager"),
  contact(735, "shipper", demoId(514), "Rit Paper", "rit.paper@example.com", "active", "Shipping clerk"),
  contact(736, "shipper", demoId(515), "Oak Furniture", "oak.furniture@example.com", "active", "Documentation"),
  contact(737, "shipper", demoId(516), "Yim Rubber", "yim.rubber@example.com", "active", "Export coordinator"),
  contact(738, "shipper", demoId(517), "Nut Feed", "nut.feed@example.com", "active", "Warehouse"),
  contact(739, "shipper", demoId(504), "Som Rice", "som.rice@example.com", "active", "Mill office"),
  contact(740, "shipper", demoId(505), "Kit Steel", "kit.steel@example.com", "active", "Shipping clerk"),
  contact(741, "consignee", demoId(613), "Rico Manila", "rico.manila@example.com", "active", "Import desk"),
  contact(742, "consignee", demoId(614), "Hafiz Johor", "hafiz.johor@example.com", "active", "Receiving"),
  contact(743, "consignee", demoId(615), "Linh Da Nang", "linh.danang@example.com", "active", "Import desk"),
  contact(744, "consignee", demoId(616), "Sari Medan", "sari.medan@example.com", "active", "Operations"),
  contact(745, "consignee", demoId(604), "Minh Saigon", "minh.saigon@example.com", "active", "Documentation"),
  contact(746, "consignee", demoId(605), "Agus Jakarta", "agus.jakarta@example.com", "active", "Receiving"),
  contact(747, "consignee", demoId(623), "Jules Spare", "jules.spare@example.com", "active", "Parts desk"),
  contact(748, "consignee", demoId(601), "Helen Pacific", "helen.pacific@example.com", "active", "Import desk"),
  contact(749, "consignee", demoId(619), "Aina Kinabalu", "aina.kinabalu@example.com", "inactive", "Operations"),
  contact(750, "shipper", demoId(520), "Vee Film", "vee.film@example.com", "active", "Plant manager"),
];

const destination = (
  n: number,
  code: string,
  name: string,
  country: string,
  portCode: string,
  portName: string,
  status: DemoStatus = "active",
): DemoDestination => ({
  id: demoId(n),
  code,
  name,
  country,
  portCode,
  portName,
  status,
  version: 1,
  createdAt: "2026-11-01T02:00:00.000Z",
  updatedAt: "2026-12-01T02:00:00.000Z",
});

export const demoDestinations: DemoDestination[] = [
  destination(101, "DST-000101", "Singapore", "SG", "SGSIN", "Singapore"),
  destination(102, "DST-000102", "Port Klang", "MY", "MYPKG", "Port Klang"),
  destination(103, "DST-000103", "Laem Chabang", "TH", "THLCH", "Laem Chabang"),
  destination(104, "DST-000104", "Ho Chi Minh City", "VN", "VNSGN", "Cat Lai"),
  destination(105, "DST-000105", "Jakarta", "ID", "IDJKT", "Tanjung Priok"),
  destination(106, "DST-000106", "Bangkok", "TH", "THBKK", "Bangkok"),
  destination(107, "DST-000107", "Manila", "PH", "PHMNL", "Manila"),
  destination(108, "DST-000108", "Songkhla", "TH", "THSGZ", "Songkhla", "inactive"),
  destination(109, "DST-000109", "Penang", "MY", "MYPEN", "Penang"),
  destination(110, "DST-000110", "Haiphong", "VN", "VNHPH", "Haiphong"),
  destination(111, "DST-000111", "Surabaya", "ID", "IDSUB", "Tanjung Perak"),
  destination(112, "DST-000112", "Cebu", "PH", "PHCEB", "Cebu"),
];

function carrierSummary(carrierId: string) {
  const record = demoCarriers.find((item) => item.id === carrierId);
  if (!record) {
    throw new Error("Demonstration carrier is missing");
  }
  return { id: record.id, code: record.code, name: record.name, status: record.status };
}

function vessel(
  n: number,
  code: string,
  name: string,
  carrierId: string,
  status: DemoStatus = "active",
): DemoVessel {
  return {
    id: demoId(n),
    code,
    name,
    carrier: carrierSummary(carrierId),
    status,
    version: 1,
    createdAt: "2026-11-03T02:00:00.000Z",
    updatedAt: "2026-12-01T02:00:00.000Z",
  };
}

export const demoVessels: DemoVessel[] = [
  vessel(201, "AOC", "ACT OCEAN", demoId(1)),
  vessel(202, "PAC", "PACIFIC STAR", demoId(2)),
  vessel(203, "EAS", "EASTERN VOYAGER", demoId(3)),
  vessel(204, "MEK", "MEKONG BRIDGE", demoId(4)),
  vessel(205, "SIA", "SIAM TRADER", demoId(5)),
  vessel(206, "GUL", "GULF HORIZON", demoId(6)),
  vessel(207, "JAV", "JAVA WIND", demoId(7)),
  vessel(208, "OLD", "RIVER LEGACY", demoId(1), "inactive"),
  vessel(209, "AND", "ANDAMAN PEARL", demoId(2)),
  vessel(210, "CHA", "CHAO PHRAYA", demoId(4)),
  vessel(211, "LAN", "LANNA STAR", demoId(5)),
  vessel(212, "BAY", "BAY OF BENGAL", demoId(3)),
];

function voyage(
  n: number,
  voyageNumber: string,
  vesselId: string,
  etd: string | null,
  eta: string | null,
  status: DemoStatus = "active",
): DemoVoyage {
  const record = demoVessels.find((item) => item.id === vesselId);
  if (!record) {
    throw new Error("Demonstration vessel is missing");
  }
  return {
    id: demoId(n),
    voyageNumber,
    vessel: record,
    etd,
    eta,
    status,
    version: 1,
    createdAt: "2026-11-20T02:00:00.000Z",
    updatedAt: "2026-12-04T02:30:00.000Z",
  };
}

export const demoVoyages: DemoVoyage[] = [
  voyage(301, "0126E", demoId(201), "2026-12-18T02:00:00.000Z", "2026-12-22T01:00:00.000Z"),
  voyage(302, "0126W", demoId(202), "2026-12-20T03:00:00.000Z", "2026-12-24T02:00:00.000Z"),
  voyage(303, "0136E", demoId(203), "2026-12-22T02:30:00.000Z", "2026-12-26T01:30:00.000Z"),
  voyage(304, "0146E", demoId(204), "2027-01-08T02:00:00.000Z", "2027-01-13T01:00:00.000Z"),
  voyage(305, "0126N", demoId(205), "2026-12-16T01:00:00.000Z", "2026-12-18T08:00:00.000Z"),
  voyage(306, "0156E", demoId(206), "2027-01-12T02:00:00.000Z", "2027-01-18T01:00:00.000Z"),
  voyage(307, "0166E", demoId(207), "2027-01-15T04:00:00.000Z", "2027-01-19T02:00:00.000Z"),
  voyage(308, "0176E", demoId(201), "2027-01-20T02:00:00.000Z", "2027-01-25T01:00:00.000Z"),
  voyage(309, "0096E", demoId(201), "2026-11-12T02:00:00.000Z", "2026-11-16T01:00:00.000Z", "inactive"),
  voyage(310, "0186E", demoId(202), "2027-01-28T02:00:00.000Z", "2027-02-02T01:00:00.000Z"),
  voyage(311, "0196E", demoId(209), "2027-02-03T02:00:00.000Z", "2027-02-08T01:00:00.000Z"),
  voyage(312, "0206W", demoId(210), "2027-02-06T03:00:00.000Z", "2027-02-11T02:00:00.000Z"),
  voyage(313, "0216E", demoId(211), "2027-02-10T02:00:00.000Z", "2027-02-14T01:00:00.000Z"),
  voyage(314, "0226N", demoId(212), "2027-02-14T01:30:00.000Z", "2027-02-18T01:00:00.000Z"),
  voyage(315, "0236E", demoId(201), "2027-02-18T02:00:00.000Z", "2027-02-23T01:00:00.000Z"),
  voyage(316, "0246E", demoId(203), "2027-02-22T02:30:00.000Z", "2027-02-27T01:30:00.000Z"),
  voyage(317, "0256W", demoId(205), "2027-02-26T02:00:00.000Z", "2027-03-02T01:00:00.000Z"),
  voyage(318, "0266E", demoId(206), "2027-03-02T04:00:00.000Z", "2027-03-07T02:00:00.000Z"),
  voyage(319, "0276E", demoId(209), "2027-03-08T02:00:00.000Z", "2027-03-13T01:00:00.000Z"),
  voyage(320, "0286E", demoId(204), "2026-11-20T02:00:00.000Z", "2026-11-24T01:00:00.000Z", "inactive"),
  voyage(321, "0296E", demoId(207), "2027-03-12T02:00:00.000Z", "2027-03-16T01:00:00.000Z"),
  voyage(322, "0306W", demoId(202), "2027-03-16T03:00:00.000Z", "2027-03-20T02:00:00.000Z"),
];

const TYPES: ContainerType[] = ["20GP", "40DC", "40HC"];
const AGREED: Record<ContainerType, number> = { "20GP": 40, "40DC": 24, "40HC": 30 };

type AllocSeed = {
  n: number;
  spare: number;
  voyage: number;
  containerType: ContainerType;
  quantity: number;
  status: AllocationStatus;
  actual: number | null;
};

const allocSeeds: AllocSeed[] = [
  { n: 1001, spare: 901, voyage: 301, containerType: "20GP", quantity: 6, status: "reserved", actual: null },
  { n: 1002, spare: 901, voyage: 301, containerType: "40HC", quantity: 4, status: "confirmed", actual: 1101 },
  { n: 1003, spare: 901, voyage: 301, containerType: "40DC", quantity: 2, status: "confirmed", actual: 1102 },
  { n: 1004, spare: 902, voyage: 302, containerType: "20GP", quantity: 8, status: "confirmed", actual: 1103 },
  { n: 1005, spare: 902, voyage: 302, containerType: "40HC", quantity: 3, status: "reserved", actual: null },
  { n: 1006, spare: 902, voyage: 302, containerType: "40DC", quantity: 2, status: "released", actual: 1111 },
  { n: 1007, spare: 903, voyage: 303, containerType: "40HC", quantity: 5, status: "reserved", actual: null },
  { n: 1008, spare: 903, voyage: 303, containerType: "40DC", quantity: 4, status: "reserved", actual: null },
  { n: 1009, spare: 903, voyage: 303, containerType: "40HC", quantity: 2, status: "confirmed", actual: null },
  { n: 1010, spare: 904, voyage: 304, containerType: "20GP", quantity: 10, status: "confirmed", actual: 1104 },
  { n: 1011, spare: 904, voyage: 304, containerType: "40HC", quantity: 2, status: "confirmed", actual: 1105 },
  { n: 1012, spare: 905, voyage: 305, containerType: "40DC", quantity: 6, status: "reserved", actual: null },
  { n: 1013, spare: 905, voyage: 305, containerType: "20GP", quantity: 4, status: "reserved", actual: null },
  { n: 1014, spare: 906, voyage: 306, containerType: "40HC", quantity: 8, status: "confirmed", actual: 1106 },
  { n: 1015, spare: 906, voyage: 306, containerType: "20GP", quantity: 2, status: "reserved", actual: null },
  { n: 1016, spare: 907, voyage: 301, containerType: "20GP", quantity: 4, status: "cancelled", actual: null },
  { n: 1017, spare: 908, voyage: 307, containerType: "40HC", quantity: 3, status: "confirmed", actual: 1107 },
  { n: 1018, spare: 908, voyage: 307, containerType: "20GP", quantity: 5, status: "reserved", actual: null },
];

function voyageOf(n: number): DemoVoyage {
  const record = demoVoyages.find((item) => item.id === demoId(n));
  if (!record) {
    throw new Error("Demonstration voyage is missing");
  }
  return record;
}

export const demoAllocations: DemoAllocation[] = allocSeeds.map((seed) => {
  const sailing = voyageOf(seed.voyage);
  return {
    id: demoId(seed.n),
    spareBookingId: demoId(seed.spare),
    voyageId: sailing.id,
    voyageNumber: sailing.voyageNumber,
    etd: sailing.etd,
    actualBookingId: seed.actual === null ? null : demoId(seed.actual),
    containerType: seed.containerType,
    quantity: seed.quantity,
    status: seed.status,
  };
});

type PoolSeed = {
  n: number;
  carrier: number;
  destination: number;
  month: string;
  spare: number;
  reference: string;
  createdAt: string;
  cancelled?: { at: string; reason: string };
};

const poolSeeds: PoolSeed[] = [
  { n: 801, carrier: 1, destination: 101, month: "2026-12", spare: 901, reference: "SB-2026-0901", createdAt: "2026-12-01T03:00:00.000Z" },
  { n: 802, carrier: 2, destination: 102, month: "2026-12", spare: 902, reference: "SB-2026-0902", createdAt: "2026-12-01T04:00:00.000Z" },
  { n: 803, carrier: 3, destination: 104, month: "2026-12", spare: 903, reference: "SB-2026-0903", createdAt: "2026-12-02T03:00:00.000Z" },
  { n: 804, carrier: 4, destination: 105, month: "2027-01", spare: 904, reference: "SB-2027-0904", createdAt: "2026-12-03T03:00:00.000Z" },
  { n: 805, carrier: 5, destination: 103, month: "2026-12", spare: 905, reference: "SB-2026-0905", createdAt: "2026-12-03T05:00:00.000Z" },
  { n: 806, carrier: 6, destination: 107, month: "2027-01", spare: 906, reference: "SB-2027-0906", createdAt: "2026-12-04T03:00:00.000Z" },
  {
    n: 807,
    carrier: 1,
    destination: 106,
    month: "2026-12",
    spare: 907,
    reference: "SB-2026-0907",
    createdAt: "2026-11-28T03:00:00.000Z",
    cancelled: { at: "2026-12-05T04:00:00.000Z", reason: "Carrier withdrew the space before confirm." },
  },
  { n: 808, carrier: 7, destination: 101, month: "2027-01", spare: 908, reference: "SB-2027-0908", createdAt: "2026-12-05T03:00:00.000Z" },
];

function quantitiesFor(spareId: string): DemoQuantity[] {
  const rows = demoAllocations.filter((item) => item.spareBookingId === spareId);
  return TYPES.map((containerType) => {
    const matching = rows.filter((item) => item.containerType === containerType);
    const reservedQuantity = matching.filter((item) => item.status === "reserved").reduce((sum, item) => sum + item.quantity, 0);
    const confirmedQuantity = matching.filter((item) => item.status === "confirmed").reduce((sum, item) => sum + item.quantity, 0);
    return {
      containerType,
      agreedQuantity: AGREED[containerType],
      reservedQuantity,
      confirmedQuantity,
      availableQuantity: AGREED[containerType] - reservedQuantity - confirmedQuantity,
    };
  });
}

export const demoPools: DemoPool[] = poolSeeds.map((seed) => {
  const line = demoCarriers.find((item) => item.id === demoId(seed.carrier));
  const place = demoDestinations.find((item) => item.id === demoId(seed.destination));
  if (!line || !place) {
    throw new Error("Demonstration pool reference is missing");
  }
  return {
    id: demoId(seed.n),
    carrierId: line.id,
    carrierCode: line.code,
    carrierName: line.name,
    destinationId: place.id,
    destinationCode: place.code,
    destinationName: place.name,
    month: seed.month,
    version: 1,
    quantities: quantitiesFor(demoId(seed.spare)),
    createdAt: seed.createdAt,
    updatedAt: seed.cancelled?.at ?? "2026-12-06T02:00:00.000Z",
  };
});

export const demoSpareBookings: DemoSpareBooking[] = poolSeeds.map((seed) => {
  const pool = demoPools.find((item) => item.id === demoId(seed.n));
  if (!pool) {
    throw new Error("Demonstration pool is missing");
  }
  return {
    id: demoId(seed.spare),
    reference: seed.reference,
    monthlyPoolId: pool.id,
    destinationId: pool.destinationId,
    destinationCode: pool.destinationCode,
    destinationName: pool.destinationName,
    cancelledAt: seed.cancelled?.at ?? null,
    cancelReason: seed.cancelled?.reason ?? null,
    version: 1,
    createdAt: seed.createdAt,
    updatedAt: pool.updatedAt,
    createdByUserId: ACTOR.malee,
    allocations: demoAllocations.filter((item) => item.spareBookingId === demoId(seed.spare)),
  };
});

function actual(input: Omit<DemoActualBooking, "version" | "initiatedByActualBookingId"> & { initiatedByActualBookingId?: string | null }): DemoActualBooking {
  return { version: 1, initiatedByActualBookingId: null, ...input };
}

export const demoActualBookings: DemoActualBooking[] = [
  actual({
    id: demoId(1101),
    reference: "AB-2026-1101",
    containerType: "40HC",
    quantity: 4,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: demoId(1002),
    createdAt: "2026-12-02T06:00:00.000Z",
    reductions: [{
      id: demoId(1601),
      previousQuantity: 6,
      newQuantity: 4,
      returnedQuantity: 2,
      reason: "Consignee warehouse was short one move.",
      reasonKind: "reduction",
      actorUserId: ACTOR.anan,
      reducedAt: "2026-12-07T04:00:00.000Z",
    }],
  }),
  actual({
    id: demoId(1102),
    reference: "AB-2026-1102",
    containerType: "40DC",
    quantity: 2,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: demoId(1003),
    createdAt: "2026-12-02T07:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1103),
    reference: "AB-2026-1103",
    containerType: "20GP",
    quantity: 8,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: demoId(1004),
    createdAt: "2026-12-03T06:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1104),
    reference: "AB-2026-1104",
    containerType: "20GP",
    quantity: 10,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: demoId(1010),
    createdAt: "2026-12-04T06:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1105),
    reference: "AB-2026-1105",
    containerType: "40HC",
    quantity: 2,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: demoId(1011),
    createdAt: "2026-12-04T07:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1106),
    reference: "AB-2026-1106",
    containerType: "40HC",
    quantity: 8,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: demoId(1014),
    createdAt: "2026-12-05T06:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1107),
    reference: "AB-2027-1107",
    containerType: "40HC",
    quantity: 3,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: demoId(1017),
    createdAt: "2026-12-06T06:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1108),
    reference: "AB-2026-1108",
    containerType: "40HC",
    quantity: 2,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: null,
    createdAt: "2026-12-06T08:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1109),
    reference: "AB-2026-1109",
    containerType: "20GP",
    quantity: 1,
    status: "cancelled",
    cancellationKind: null,
    cancelReason: "Customer withdrew this container request.",
    allocationId: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1110),
    reference: "AB-2026-1110",
    containerType: "40DC",
    quantity: 3,
    status: "active",
    cancellationKind: null,
    cancelReason: null,
    allocationId: null,
    createdAt: "2026-12-07T02:00:00.000Z",
    reductions: [],
  }),
  actual({
    id: demoId(1111),
    reference: "AB-2026-1111",
    containerType: "40DC",
    quantity: 0,
    status: "cancelled",
    cancellationKind: "reduction",
    cancelReason: "Customer stopped this container.",
    allocationId: demoId(1006),
    createdAt: "2026-12-03T08:00:00.000Z",
    reductions: [{
      id: demoId(1602),
      previousQuantity: 2,
      newQuantity: 0,
      returnedQuantity: 2,
      reason: "Customer stopped this container.",
      reasonKind: "cancellation",
      actorUserId: ACTOR.pim,
      reducedAt: "2026-12-08T03:00:00.000Z",
    }],
  }),
];

type FreightSeed = {
  n: number;
  number: string;
  customer: number;
  voyage: number;
  shipper: number | null;
  consignee: number | null;
  customerContact: number | null;
  status: "draft" | "cancelled";
  reason?: string;
  createdAt: string;
  updatedAt: string;
};

const freightSeeds: FreightSeed[] = [
  { n: 1201, number: "AFB-2026-1001", customer: 401, voyage: 301, shipper: 501, consignee: 601, customerContact: 701, status: "draft", createdAt: "2026-12-02T01:00:00.000Z", updatedAt: "2026-12-06T01:00:00.000Z" },
  { n: 1202, number: "AFB-2026-1002", customer: 402, voyage: 302, shipper: 502, consignee: 603, customerContact: 703, status: "draft", createdAt: "2026-12-02T02:00:00.000Z", updatedAt: "2026-12-06T02:00:00.000Z" },
  { n: 1203, number: "AFB-2026-1003", customer: 403, voyage: 303, shipper: 503, consignee: 604, customerContact: 704, status: "draft", createdAt: "2026-12-03T01:00:00.000Z", updatedAt: "2026-12-06T03:00:00.000Z" },
  { n: 1204, number: "AFB-2026-1004", customer: 404, voyage: 304, shipper: 504, consignee: 605, customerContact: 705, status: "draft", createdAt: "2026-12-03T02:00:00.000Z", updatedAt: "2026-12-07T01:00:00.000Z" },
  { n: 1205, number: "AFB-2026-1005", customer: 405, voyage: 305, shipper: 505, consignee: 601, customerContact: 706, status: "draft", createdAt: "2026-12-04T01:00:00.000Z", updatedAt: "2026-12-07T02:00:00.000Z" },
  { n: 1206, number: "AFB-2026-1006", customer: 406, voyage: 306, shipper: 501, consignee: 602, customerContact: null, status: "draft", createdAt: "2026-12-04T03:00:00.000Z", updatedAt: "2026-12-07T03:00:00.000Z" },
  { n: 1207, number: "AFB-2026-1007", customer: 407, voyage: 307, shipper: 502, consignee: 602, customerContact: null, status: "draft", createdAt: "2026-12-05T01:00:00.000Z", updatedAt: "2026-12-07T04:00:00.000Z" },
  { n: 1208, number: "AFB-2026-1008", customer: 401, voyage: 308, shipper: 503, consignee: 601, customerContact: 702, status: "draft", createdAt: "2026-12-05T02:00:00.000Z", updatedAt: "2026-12-07T05:00:00.000Z" },
  { n: 1209, number: "AFB-2026-1009", customer: 402, voyage: 301, shipper: 501, consignee: 603, customerContact: 703, status: "draft", createdAt: "2026-12-05T04:00:00.000Z", updatedAt: "2026-12-08T01:00:00.000Z" },
  { n: 1210, number: "AFB-2026-1010", customer: 403, voyage: 302, shipper: null, consignee: 604, customerContact: 704, status: "draft", createdAt: "2026-12-06T01:30:00.000Z", updatedAt: "2026-12-08T02:00:00.000Z" },
  { n: 1211, number: "AFB-2026-1011", customer: 404, voyage: 310, shipper: 504, consignee: 605, customerContact: 705, status: "draft", createdAt: "2026-12-06T03:00:00.000Z", updatedAt: "2026-12-08T03:00:00.000Z" },
  { n: 1212, number: "AFB-2026-1012", customer: 405, voyage: 303, shipper: 505, consignee: null, customerContact: 706, status: "draft", createdAt: "2026-12-06T05:00:00.000Z", updatedAt: "2026-12-08T04:00:00.000Z" },
  { n: 1213, number: "AFB-2026-1013", customer: 401, voyage: 305, shipper: 501, consignee: 601, customerContact: 701, status: "cancelled", reason: "Customer moved the cargo to a later sailing.", createdAt: "2026-11-20T02:00:00.000Z", updatedAt: "2026-12-04T08:00:00.000Z" },
  { n: 1214, number: "AFB-2026-1014", customer: 406, voyage: 304, shipper: 502, consignee: 602, customerContact: null, status: "cancelled", reason: "Shipper could not make the CY cut-off.", createdAt: "2026-11-22T02:00:00.000Z", updatedAt: "2026-12-05T08:00:00.000Z" },
];

function partyOf(list: DemoParty[], n: number | null): DemoParty | null {
  if (n === null) return null;
  return list.find((item) => item.id === demoId(n)) ?? null;
}

function contactOf(n: number | null): DemoContact | null {
  if (n === null) return null;
  return demoContacts.find((item) => item.id === demoId(n)) ?? null;
}

export const demoFreightBookings: DemoFreightBooking[] = freightSeeds.map((seed) => {
  const customer = partyOf(demoCustomers, seed.customer);
  const sailing = voyageOf(seed.voyage);
  const shipper = partyOf(demoShippers, seed.shipper);
  const consignee = partyOf(demoConsignees, seed.consignee);
  const customerContact = contactOf(seed.customerContact);
  if (!customer) {
    throw new Error("Demonstration customer is missing");
  }
  return {
    id: demoId(seed.n),
    bookingNumber: seed.number,
    status: seed.status,
    version: 1,
    customerId: customer.id,
    customerCode: customer.code,
    customerCompanyName: customer.companyName,
    voyageId: sailing.id,
    voyageNumber: sailing.voyageNumber,
    vesselName: sailing.vessel.name,
    etd: sailing.etd,
    shipperId: shipper?.id ?? null,
    shipperCode: shipper?.code ?? null,
    shipperCompanyName: shipper?.companyName ?? null,
    consigneeId: consignee?.id ?? null,
    consigneeCode: consignee?.code ?? null,
    consigneeCompanyName: consignee?.companyName ?? null,
    customerContactId: customerContact?.id ?? null,
    customerContactName: customerContact?.contactName ?? null,
    customerContactEmail: customerContact?.email ?? null,
    customerContactPhone: customerContact?.phone ?? null,
    shipperContactId: null,
    shipperContactName: null,
    shipperContactEmail: null,
    shipperContactPhone: null,
    consigneeContactId: null,
    consigneeContactName: null,
    consigneeContactEmail: null,
    consigneeContactPhone: null,
    cancelReason: seed.reason ?? null,
    cancelledAt: seed.status === "cancelled" ? seed.updatedAt : null,
    createdAt: seed.createdAt,
    updatedAt: seed.updatedAt,
  };
});

const taskStatuses: Array<DemoTask["status"]> = ["pending", "completed", "pending"];
const taskTypes: Array<DemoTask["taskType"]> = ["si", "vgm", "bl"];

export const demoTasks: DemoTask[] = demoFreightBookings.slice(0, 5).flatMap((booking, bookingIndex) =>
  taskTypes.map((taskType, taskIndex) => {
    const status = booking.status === "cancelled" ? "cancelled" : taskStatuses[(bookingIndex + taskIndex) % taskStatuses.length]!;
    return {
      id: demoId(1301 + bookingIndex * 3 + taskIndex),
      bookingId: booking.id,
      taskType,
      status,
      version: 1,
      completedOn: status === "completed" ? "2026-12-06" : null,
      documentNumber: status === "completed" ? `DOC-${booking.bookingNumber}-${taskType.toUpperCase()}` : null,
      remarks: status === "pending" ? "Waiting on the shipper pack." : null,
    };
  }),
);

export const demoCutoffs: DemoCutoff[] = demoVoyages
  .filter((item) => item.etd && item.id !== demoId(310))
  .flatMap((item, voyageIndex) => {
    const etd = item.etd ?? "";
    const specs: Array<DemoCutoff["cutoffType"]> = ["cy", "si_esi", "vgm"];
    return specs.map((cutoffType, index) => ({
      id: demoId(1401 + voyageIndex * 3 + index),
      voyageId: item.id,
      cutoffType,
      cutoffAt: hoursBefore(etd, (3 - index) * 24),
      version: 1,
      updatedAt: "2026-12-04T02:30:00.000Z",
    }));
  });

export const demoDeletedCutoffs: Array<DemoCutoff & { deletedAt: string }> = [
  {
    id: demoId(1490),
    voyageId: demoId(309),
    cutoffType: "vgm",
    cutoffAt: "2026-11-10T03:00:00.000Z",
    version: 2,
    updatedAt: "2026-11-11T02:00:00.000Z",
    deletedAt: "2026-11-11T02:00:00.000Z",
  },
];

function fieldHistory(
  n: number,
  fieldName: string,
  previousValue: string | null,
  newValue: string | null,
  reason: string,
  actorUserId: string,
  createdAt: string,
): DemoFieldHistory {
  return { id: demoId(n), fieldName, previousValue, newValue, reason, actorUserId, createdAt, source: "manual" };
}

export const demoFieldHistory = new Map<string, DemoFieldHistory[]>([
  [demoId(1), [fieldHistory(1501, "name", "Evergreen Line", "Evergreen", "Align the carrier name", ACTOR.malee, "2026-12-01T02:00:00.000Z")]],
  [demoId(2), [fieldHistory(1502, "phone", null, "+66-2-000-2000", "Add the line desk phone", ACTOR.anan, "2026-12-01T03:00:00.000Z")]],
  [demoId(201), [fieldHistory(1503, "name", "ACT OCEAN 1", "ACT OCEAN", "Correct the vessel name", ACTOR.pim, "2026-12-01T04:00:00.000Z")]],
  [demoId(301), [fieldHistory(1504, "etd", "2026-12-17T02:00:00.000Z", "2026-12-18T02:00:00.000Z", "Carrier revised the sailing", ACTOR.malee, "2026-12-04T02:30:00.000Z")]],
  [demoId(101), [fieldHistory(1505, "portName", "PSA", "Singapore", "Use the port name customers recognise", ACTOR.anan, "2026-12-01T05:00:00.000Z")]],
  [demoId(401), [fieldHistory(1506, "companyName", "Siam Global Trading", "Siam Global Trading Co., Ltd.", "Add the legal suffix", ACTOR.pim, "2026-11-18T02:00:00.000Z")]],
  [demoId(501), [fieldHistory(1507, "phone", null, "+66-2-000-1100", "Record the shipper phone", ACTOR.malee, "2026-11-19T02:00:00.000Z")]],
  [demoId(601), [fieldHistory(1508, "email", null, "office@example.com", "Record the consignee desk", ACTOR.anan, "2026-11-19T03:00:00.000Z")]],
  [demoId(701), [fieldHistory(1509, "email", "kanya@example.com", "kanya.preecha@example.com", "Use the full mailbox", ACTOR.pim, "2026-11-21T02:00:00.000Z")]],
  [demoId(1201), [fieldHistory(1510, "bookingNumber", null, "AFB-2026-1001", "Assign the booking number", ACTOR.malee, "2026-12-02T01:10:00.000Z")]],
  [demoId(1213), [fieldHistory(1511, "status", "draft", "cancelled", "Customer moved the cargo to a later sailing.", ACTOR.anan, "2026-12-04T08:00:00.000Z")]],
]);

export const demoPoolHistory = new Map<string, Array<{
  id: string;
  containerType: ContainerType;
  previousAgreed: number | null;
  newAgreed: number;
  actorUserId: string;
  reason: string | null;
  createdAt: string;
}>>(
  demoPools.map((pool) => [
    pool.id,
    TYPES.map((containerType, index) => ({
      id: demoId(1700 + Number(pool.id.slice(-3)) * 10 + index),
      containerType,
      previousAgreed: null,
      newAgreed: AGREED[containerType],
      actorUserId: ACTOR.malee,
      reason: null,
      createdAt: pool.createdAt,
    })),
  ]),
);

export const demoSpareHistory = new Map<string, DemoEventHistory[]>(
  demoSpareBookings.map((booking, bookingIndex) => [
    booking.id,
    booking.allocations
      .filter((item) => item.status === "reserved" || item.status === "confirmed")
      .slice(0, 2)
      .map((item, index) => ({
        id: demoId(1801 + bookingIndex * 2 + index),
        event: item.status,
        containerType: item.containerType,
        quantity: item.quantity,
        reason: item.status === "confirmed" ? "Customer confirmed the space." : "Space held for this spare booking.",
        createdAt: booking.createdAt,
      })),
  ]),
);

export const demoAllocationHistory = new Map<string, DemoEventHistory[]>(
  demoAllocations
    .filter((item) => item.status === "confirmed" || item.status === "released")
    .slice(0, 4)
    .map((item, index) => [
      item.id,
      [{
        id: demoId(1901 + index),
        event: item.status,
        quantity: item.quantity,
        reason: item.status === "released" ? "Quantity reduced to zero on the actual booking." : "Allocation confirmed.",
        createdAt: "2026-12-06T02:00:00.000Z",
      }],
    ]),
);

const cutoffHistoryOwner = demoCutoffs[0];
export const demoCutoffHistory = new Map<string, DemoFieldHistory[]>(
  cutoffHistoryOwner
    ? [[cutoffHistoryOwner.id, [fieldHistory(1550, "cutoffAt", hoursBefore(cutoffHistoryOwner.cutoffAt, 24), cutoffHistoryOwner.cutoffAt, "Carrier moved the CY deadline", ACTOR.malee, cutoffHistoryOwner.updatedAt)]]]
    : [],
);

export function isDemoRecordId(id: string | undefined): boolean {
  return Boolean(id && /^11111111-1111-4111-8111-\d{12}$/.test(id));
}

export function spareContextForPool(poolId: string): { id: string; reference: string; voyageNumber: string } | null {
  const booking = demoSpareBookings.find((item) => item.monthlyPoolId === poolId);
  if (!booking) return null;
  return {
    id: booking.id,
    reference: booking.reference,
    voyageNumber: booking.allocations[0]?.voyageNumber ?? "—",
  };
}

export function cutoffsForVoyage(voyageId: string): DemoCutoff[] {
  return demoCutoffs.filter((item) => item.voyageId === voyageId);
}

export function demoVoyagesForVessel(vesselId: string): DemoVoyage[] {
  return demoVoyages.filter((item) => item.vessel.id === vesselId);
}

export function demoSummaries(module: string): SummaryItem[] {
  switch (module) {
    case "carriers":
      return countStatus(demoCarriers);
    case "destinations":
      return countStatus(demoDestinations);
    case "vessels":
      return countStatus(demoVessels);
    case "voyages":
      return countStatus(demoVoyages);
    case "customers":
      return countStatus(demoCustomers);
    case "shippers":
      return countStatus(demoShippers);
    case "consignees":
      return countStatus(demoConsignees);
    case "contacts":
      return countStatus(demoContacts);
    case "freight":
      return [
        { label: "Freight bookings", value: demoFreightBookings.length },
        { label: "Draft", value: demoFreightBookings.filter((item) => item.status === "draft").length },
        { label: "Cancelled", value: demoFreightBookings.filter((item) => item.status === "cancelled").length },
        { label: "Pending DOC tasks", value: demoTasks.filter((item) => item.status === "pending").length },
      ];
    case "pools": {
      const available = demoPools.reduce((sum, pool) => sum + pool.quantities.reduce((inner, row) => inner + row.availableQuantity, 0), 0);
      return [
        { label: "Monthly pools", value: demoPools.length },
        { label: "Spare bookings", value: demoSpareBookings.length },
        { label: "Available containers", value: available },
      ];
    }
    case "spare":
      return [
        { label: "Spare bookings", value: demoSpareBookings.length },
        { label: "Open", value: demoSpareBookings.filter((item) => !item.cancelledAt).length },
        { label: "Cancelled", value: demoSpareBookings.filter((item) => item.cancelledAt).length },
      ];
    case "actual":
      return [
        { label: "Actual bookings", value: demoActualBookings.length },
        { label: "Active", value: demoActualBookings.filter((item) => item.status === "active").length },
        { label: "Cancelled", value: demoActualBookings.filter((item) => item.status === "cancelled").length },
        { label: "Linked", value: demoActualBookings.filter((item) => item.allocationId).length },
      ];
    default:
      return [];
  }
}

function countStatus(items: Array<{ status: DemoStatus }>): SummaryItem[] {
  return [
    { label: "Records", value: items.length },
    { label: "Active", value: items.filter((item) => item.status === "active").length },
    { label: "Inactive", value: items.filter((item) => item.status === "inactive").length },
  ];
}

export function demoRecordCounts(): Record<string, number> {
  return {
    carriers: demoCarriers.length,
    destinations: demoDestinations.length,
    vessels: demoVessels.length,
    voyages: demoVoyages.length,
    customers: demoCustomers.length,
    shippers: demoShippers.length,
    consignees: demoConsignees.length,
    contacts: demoContacts.length,
    pools: demoPools.length,
    spareBookings: demoSpareBookings.length,
    allocations: demoAllocations.length,
    actualBookings: demoActualBookings.length,
    freightBookings: demoFreightBookings.length,
    docTasks: demoTasks.length,
    cutoffs: demoCutoffs.length,
    fieldHistory: demoFieldHistory.size,
  };
}

export function recentDemoActivity(): Array<{
  id: string;
  action: string;
  reference: string;
  previousValue: string;
  newValue: string;
  reason: string;
  actor: string;
  at: string;
  source: string;
}> {
  return [
    { id: demoId(1510), action: "Assign booking number", reference: "AFB-2026-1001", previousValue: "—", newValue: "AFB-2026-1001", reason: "Assign the booking number", actor: ACTOR.malee, at: "2026-12-02T01:10:00.000Z", source: "manual" },
    { id: demoId(1511), action: "Cancel freight booking", reference: "AFB-2026-1013", previousValue: "draft", newValue: "cancelled", reason: "Customer moved the cargo to a later sailing.", actor: ACTOR.anan, at: "2026-12-04T08:00:00.000Z", source: "manual" },
    { id: demoId(1504), action: "Revise ETD", reference: "0126E", previousValue: "2026-12-17T02:00:00.000Z", newValue: "2026-12-18T02:00:00.000Z", reason: "Carrier revised the sailing", actor: ACTOR.malee, at: "2026-12-04T02:30:00.000Z", source: "manual" },
    { id: demoId(1601), action: "Reduce quantity", reference: "AB-2026-1101", previousValue: "6", newValue: "4", reason: "Consignee warehouse was short one move.", actor: ACTOR.anan, at: "2026-12-07T04:00:00.000Z", source: "manual" },
    { id: demoId(1602), action: "Cancel by reduction", reference: "AB-2026-1111", previousValue: "2", newValue: "0", reason: "Customer stopped this container.", actor: ACTOR.pim, at: "2026-12-08T03:00:00.000Z", source: "manual" },
    { id: demoId(1501), action: "Rename carrier", reference: "EGLV", previousValue: "Evergreen Line", newValue: "Evergreen", reason: "Align the carrier name", actor: ACTOR.malee, at: "2026-12-01T02:00:00.000Z", source: "manual" },
  ];
}

export function demoTaskRows(): Array<{
  id: string;
  task: string;
  bookingId: string;
  bookingNumber: string;
  customer: string;
  status: DemoTask["status"];
}> {
  const labels = { si: "SI", vgm: "VGM", bl: "B/L" };
  return demoTasks.map((task) => {
    const booking = demoFreightBookings.find((item) => item.id === task.bookingId);
    return {
      id: task.id,
      task: labels[task.taskType],
      bookingId: task.bookingId,
      bookingNumber: booking?.bookingNumber ?? "Draft",
      customer: booking?.customerCompanyName ?? "—",
      status: task.status,
    };
  });
}

export function demoCutoffRows(): Array<{
  id: string;
  voyageId: string;
  vessel: string;
  voyageNumber: string;
  cy: string | null;
  si: string | null;
  vgm: string | null;
  updatedAt: string;
}> {
  return demoVoyages
    .filter((item) => item.status === "active")
    .map((item) => {
      const rows = cutoffsForVoyage(item.id);
      const at = (type: DemoCutoff["cutoffType"]) => rows.find((row) => row.cutoffType === type)?.cutoffAt ?? null;
      return {
        id: item.id,
        voyageId: item.id,
        vessel: item.vessel.name,
        voyageNumber: item.voyageNumber,
        cy: at("cy"),
        si: at("si_esi"),
        vgm: at("vgm"),
        updatedAt: rows[0]?.updatedAt ?? item.updatedAt,
      };
    })
    .filter((item) => item.cy || item.si || item.vgm);
}
