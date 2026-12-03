import { DemoShopType } from '../../shared/constants/tenant.constants'

/**
 * Sample data for demo shops (docs/backlog/demo-tenant.md). Prices are in USD.
 * `seedDemoShop` posts this through the real write paths, so stock, cash and
 * profit come out of the same code a paying shop runs.
 */
export type DemoProduct = {
	name: string
	latinName: string
	purchasePrice: number
	retailPrice: number
	/** Units bought on the sample purchase; at least what the sample sales sell. */
	purchaseQuantity: number
}

export type DemoFixture = {
	supplierName: string
	products: DemoProduct[]
}

export const DEMO_WAREHOUSE_NAME = 'المحل الرئيسي'
export const DEMO_CUSTOMER_NAMES = ['أحمد خالد', 'سارة محمود'] as const
export const DEMO_PRIMARY_CURRENCY = { name: '$', internalCode: 'USD' }
/** The products page refuses "Add product" until a unit exists; every sample product uses it. */
export const DEMO_UNIT = { name: 'قطعة', internalCode: 'PCS' }
/** Same rate as the dev seed (seed-app-tenant.ts); the owner can change it in settings. */
export const DEMO_SECONDARY_CURRENCY = {
	name: 'ليرة سورية',
	internalCode: 'SYP',
	sypPerUsd: 15000,
}

export type DemoSale = {
	isCredit: boolean
	/** Position in DEMO_CUSTOMER_NAMES; credit sales need one. */
	customerIndex?: number
	lines: Array<{ productIndex: number; quantity: number }>
}

/** The same sales for every type: three cash sales and one credit sale the first customer owes. */
export const DEMO_SALES: DemoSale[] = [
	{
		isCredit: false,
		lines: [
			{ productIndex: 0, quantity: 2 },
			{ productIndex: 1, quantity: 1 },
		],
	},
	{
		isCredit: false,
		lines: [
			{ productIndex: 2, quantity: 1 },
			{ productIndex: 5, quantity: 3 },
		],
	},
	{ isCredit: false, lines: [{ productIndex: 7, quantity: 1 }] },
	{
		isCredit: true,
		customerIndex: 0,
		lines: [
			{ productIndex: 3, quantity: 2 },
			{ productIndex: 4, quantity: 1 },
		],
	},
]

const product = (
	name: string,
	latinName: string,
	purchasePrice: number,
	retailPrice: number,
	purchaseQuantity: number,
): DemoProduct => ({
	name,
	latinName,
	purchasePrice,
	retailPrice,
	purchaseQuantity,
})

export const DEMO_FIXTURES: Record<DemoShopType, DemoFixture> = {
	clothing: {
		supplierName: 'مؤسسة الأناقة لتجارة الألبسة',
		products: [
			product('تيشيرت قطن رجالي', "Men's cotton T-shirt", 4, 8, 30),
			product('بنطلون جينز رجالي', "Men's jeans", 12, 22, 20),
			product('قميص رسمي رجالي', "Men's dress shirt", 9, 17, 15),
			product('هودي شتوي', 'Winter hoodie', 11, 20, 15),
			product('جاكيت جلد', 'Leather jacket', 30, 55, 8),
			product('فستان نسائي', "Women's dress", 15, 28, 12),
			product('تنورة نسائية', "Women's skirt", 8, 15, 10),
			product('عباية سوداء', 'Black abaya', 18, 35, 10),
			product('شال حرير', 'Silk scarf', 3, 7, 25),
			product('جرابات قطن (3 أزواج)', 'Cotton socks (3 pairs)', 1.5, 3.5, 40),
			product('تيشيرت أطفال', "Kids' T-shirt", 2.5, 5, 25),
			product('بنطلون أطفال', "Kids' trousers", 5, 9, 15),
			product('بيجامة قطن', 'Cotton pyjamas', 7, 13, 12),
			product('كنزة صوف', 'Wool sweater', 10, 19, 10),
			product('شورت رياضي', 'Sports shorts', 4, 8, 20),
			product('حزام جلد', 'Leather belt', 4, 9, 15),
			product('طاقية', 'Cap', 2, 5, 20),
			product('بدلة رياضية', 'Tracksuit', 14, 26, 10),
			product('قميص بولو', 'Polo shirt', 6, 12, 15),
			product('ليغنز نسائي', "Women's leggings", 4, 8, 15),
			product('معطف شتوي', 'Winter coat', 28, 50, 6),
			product('ملابس داخلية (3 قطع)', 'Underwear (3 pieces)', 3, 6, 25),
		],
	},
	smoking: {
		supplierName: 'شركة النخبة لمستلزمات التدخين',
		products: [
			product('ولاعة غاز', 'Gas lighter', 0.3, 0.75, 100),
			product('ولاعة زيبو', 'Zippo-style lighter', 6, 12, 10),
			product(
				'فحم أرجيلة سريع (10 أقراص)',
				'Quick hookah charcoal (10)',
				0.6,
				1.25,
				50,
			),
			product('فحم جوز الهند (1 كغ)', 'Coconut charcoal (1 kg)', 2.5, 4.5, 30),
			product('معسل تفاحتين 250 غ', 'Double apple shisha 250 g', 2.8, 4.5, 40),
			product('معسل نعناع 250 غ', 'Mint shisha 250 g', 2.8, 4.5, 40),
			product('معسل علكة 250 غ', 'Gum shisha 250 g', 2.8, 4.5, 30),
			product('أرجيلة متوسطة', 'Medium hookah', 15, 28, 8),
			product('أرجيلة صغيرة', 'Small hookah', 9, 17, 8),
			product('نربيش أرجيلة', 'Hookah hose', 2, 4, 25),
			product('رأس أرجيلة فخار', 'Clay hookah bowl', 1, 2.5, 25),
			product('ملقط فحم', 'Charcoal tongs', 0.5, 1.25, 20),
			product('ورق ألمنيوم أرجيلة', 'Hookah foil', 0.4, 1, 40),
			product('مباسم بلاستيك (50)', 'Plastic mouth tips (50)', 0.8, 2, 30),
			product('ورق لف', 'Rolling papers', 0.3, 0.75, 60),
			product('فلاتر لف', 'Rolling filters', 0.4, 1, 50),
			product('علبة سجائر معدن', 'Metal cigarette case', 2, 4.5, 15),
			product('منفضة زجاج', 'Glass ashtray', 1, 2.5, 20),
			product('سيجارة إلكترونية', 'E-cigarette device', 12, 22, 10),
			product('سائل سيجارة إلكترونية 30 مل', 'E-liquid 30 ml', 3, 6, 30),
			product('غاز ولاعات', 'Lighter gas refill', 0.8, 1.75, 30),
			product('ماسورة أرجيلة ستانلس', 'Stainless hookah stem', 10, 19, 6),
		],
	},
	electronics: {
		supplierName: 'شركة التقنية الحديثة للإلكترونيات',
		products: [
			product('سماعة رأس سلكية', 'Wired headphones', 4, 8, 20),
			product('سماعة بلوتوث', 'Bluetooth earbuds', 10, 19, 15),
			product('سماعة سبيكر بلوتوث', 'Bluetooth speaker', 12, 22, 10),
			product('شاحن حائط سريع', 'Fast wall charger', 4, 8, 20),
			product('كيبل USB-C', 'USB-C cable', 1, 3, 40),
			product('بطاريات AA (4)', 'AA batteries (4)', 0.8, 1.75, 50),
			product('فلاشة 32 غيغا', 'USB flash drive 32 GB', 3, 6, 20),
			product('ماوس لاسلكي', 'Wireless mouse', 4, 8, 15),
			product('لوحة مفاتيح', 'Keyboard', 6, 11, 10),
			product('بطاقة ذاكرة 64 غيغا', 'Memory card 64 GB', 5, 9, 15),
			product('مشترك كهرباء 4 مخارج', 'Power strip 4 sockets', 3.5, 7, 15),
			product('لمبة LED ذكية', 'Smart LED bulb', 3, 6.5, 20),
			product('كاميرا مراقبة واي فاي', 'Wi-Fi security camera', 18, 32, 6),
			product('راوتر واي فاي', 'Wi-Fi router', 20, 35, 6),
			product('ساعة ذكية', 'Smartwatch', 22, 40, 6),
			product('باور بانك 10000', 'Power bank 10000 mAh', 8, 15, 12),
			product('كيبل HDMI', 'HDMI cable', 1.5, 3.5, 20),
			product('ريموت تلفزيون عام', 'Universal TV remote', 2.5, 5, 15),
			product('مكواة شعر', 'Hair straightener', 9, 17, 8),
			product('ماكينة حلاقة', 'Electric shaver', 12, 22, 8),
			product('غلاية كهربائية', 'Electric kettle', 8, 15, 8),
			product('مروحة مكتب', 'Desk fan', 7, 13, 8),
		],
	},
	cosmetics: {
		supplierName: 'مؤسسة الجمال لمستحضرات التجميل',
		products: [
			product('أحمر شفاه', 'Lipstick', 2.5, 6, 30),
			product('ماسكارا', 'Mascara', 3, 7, 25),
			product('كريم أساس', 'Foundation', 6, 13, 15),
			product('كحل عيون', 'Eyeliner', 1.5, 4, 30),
			product('ظلال عيون', 'Eyeshadow palette', 5, 11, 12),
			product('مزيل مكياج', 'Makeup remover', 2.5, 5.5, 20),
			product('كريم مرطب للوجه', 'Face moisturizer', 4, 9, 20),
			product('واقي شمس', 'Sunscreen', 5, 10, 15),
			product('شامبو 400 مل', 'Shampoo 400 ml', 2, 4.5, 25),
			product('بلسم شعر', 'Hair conditioner', 2, 4.5, 20),
			product('زيت شعر', 'Hair oil', 2.5, 5.5, 15),
			product('طلاء أظافر', 'Nail polish', 1, 2.5, 40),
			product('مزيل طلاء أظافر', 'Nail polish remover', 0.8, 2, 20),
			product('عطر نسائي 50 مل', "Women's perfume 50 ml", 10, 22, 10),
			product('مزيل عرق', 'Deodorant', 1.5, 3.5, 30),
			product('غسول وجه', 'Face wash', 3, 6.5, 20),
			product('ماسك وجه', 'Face mask', 1, 2.5, 30),
			product('فرشاة مكياج (طقم)', 'Makeup brush set', 4, 9, 10),
			product('بودرة وجه', 'Face powder', 4, 8.5, 12),
			product('مناكير ومقص أظافر', 'Nail clipper set', 1.5, 3.5, 15),
			product('كريم يدين', 'Hand cream', 1.5, 3.5, 25),
			product('صبغة شعر', 'Hair dye', 3, 6, 15),
		],
	},
	minimarket: {
		supplierName: 'شركة الخير لتوزيع المواد الغذائية',
		products: [
			product('ماء 1.5 لتر', 'Water 1.5 L', 0.15, 0.35, 120),
			product('كولا 330 مل', 'Cola 330 ml', 0.25, 0.5, 96),
			product('عصير برتقال 1 لتر', 'Orange juice 1 L', 0.7, 1.25, 30),
			product('حليب 1 لتر', 'Milk 1 L', 0.75, 1.1, 30),
			product('خبز توست', 'Toast bread', 0.55, 0.9, 25),
			product('أرز 1 كغ', 'Rice 1 kg', 0.9, 1.4, 40),
			product('سكر 1 كغ', 'Sugar 1 kg', 0.6, 0.85, 40),
			product('زيت دوار الشمس 1.5 لتر', 'Sunflower oil 1.5 L', 1.8, 2.6, 20),
			product('شاي 100 كيس', 'Tea 100 bags', 1.5, 2.25, 20),
			product('قهوة عربية 250 غ', 'Arabic coffee 250 g', 2.2, 3.25, 15),
			product('معكرونة 500 غ', 'Pasta 500 g', 0.35, 0.6, 40),
			product('تونة علبة', 'Tuna can', 0.8, 1.25, 40),
			product('حمص علبة', 'Chickpeas can', 0.3, 0.55, 40),
			product('بيض (30)', 'Eggs (30)', 2.6, 3.5, 15),
			product('لبنة 500 غ', 'Labneh 500 g', 1.1, 1.6, 15),
			product('جبنة بيضاء 500 غ', 'White cheese 500 g', 1.6, 2.4, 15),
			product('شيبس كبير', 'Chips large bag', 0.4, 0.75, 50),
			product('شوكولاتة', 'Chocolate bar', 0.3, 0.6, 60),
			product('بسكويت', 'Biscuits', 0.2, 0.4, 60),
			product('مناديل ورقية', 'Tissues box', 0.5, 0.9, 30),
			product('مسحوق غسيل 3 كغ', 'Laundry powder 3 kg', 3.5, 5, 12),
			product('سائل جلي', 'Dish soap', 0.7, 1.2, 25),
		],
	},
	phones: {
		supplierName: 'شركة الاتصال الأول للهواتف',
		products: [
			product('هاتف ذكي اقتصادي', 'Budget smartphone', 70, 95, 6),
			product('هاتف ذكي متوسط', 'Mid-range smartphone', 150, 195, 5),
			product('شاحن سريع 25 واط', 'Fast charger 25 W', 4, 9, 20),
			product('كيبل لايتنينغ', 'Lightning cable', 1.5, 4, 30),
			product('كيبل USB-C', 'USB-C cable', 1, 3, 30),
			product('كفر سيليكون', 'Silicone case', 1, 3.5, 40),
			product('كفر محفظة جلد', 'Leather wallet case', 3, 7, 20),
			product('لاصقة شاشة زجاج', 'Glass screen protector', 0.5, 2.5, 50),
			product('سماعة بلوتوث', 'Bluetooth earbuds', 10, 19, 12),
			product('سماعة سلكية', 'Wired earphones', 1.5, 4, 25),
			product('باور بانك 20000', 'Power bank 20000 mAh', 12, 20, 10),
			product('شاحن سيارة', 'Car charger', 2.5, 6, 15),
			product('حامل هاتف للسيارة', 'Car phone holder', 2, 5, 15),
			product('ساعة ذكية', 'Smartwatch', 22, 38, 6),
			product('بطاقة ذاكرة 128 غيغا', 'Memory card 128 GB', 8, 14, 10),
			product('شاحن لاسلكي', 'Wireless charger', 6, 12, 10),
			product('عصا سيلفي', 'Selfie stick', 2, 5, 12),
			product('حامل هاتف مكتبي', 'Desk phone stand', 1.5, 4, 15),
			product('سماعة رأس لاسلكية', 'Wireless headphones', 15, 27, 6),
			product('محول USB-C إلى سماعة', 'USB-C to headphone adapter', 1, 3, 20),
			product('بطارية هاتف بديلة', 'Replacement phone battery', 6, 12, 8),
			product('كرت شحن رصيد 5 دولار', 'Prepaid top-up card 5 USD', 4.8, 5, 30),
		],
	},
}
