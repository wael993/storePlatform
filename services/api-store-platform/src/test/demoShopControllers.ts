import ProductController from '../apis/api.controller'
import BuyingInvoiceController from '../apis/buying-invoice/api.controller'
import CustomerController from '../apis/customer/api.controller'
import ProductsMapper from '../apis/mappings/ProductsMapper'
import SellingInvoiceController from '../apis/selling-invoice/api.controller'
import SettingController from '../apis/setting/api.controller'
import SupplierController from '../apis/supplier/api.controller'
import { DemoShopControllers } from '../apis/tenant/demoShop'
import DocumentController from '../shared/documents/documentController'

/** The same wiring as `createApp`, limited to what the seeder calls. */
export const buildDemoShopControllers = (): DemoShopControllers => {
	const documentController = new DocumentController()
	const productController = new ProductController(
		new ProductsMapper(),
		documentController,
	)
	const customerController = new CustomerController(
		documentController,
		productController,
	)
	const supplierController = new SupplierController(
		documentController,
		productController,
	)
	const settingController = new SettingController(
		productController,
		documentController,
	)
	const sellingInvoiceController = new SellingInvoiceController(
		documentController,
		productController,
	)
	const buyingInvoiceController = new BuyingInvoiceController(
		documentController,
		productController,
	)

	productController.setCustomerController(customerController)
	productController.setSupplierController(supplierController)
	productController.setSettingController(settingController)
	productController.setSellingInvoiceController(sellingInvoiceController)
	productController.setBuyingInvoiceController(buyingInvoiceController)

	return {
		productController,
		settingController,
		customerController,
		supplierController,
		buyingInvoiceController,
		sellingInvoiceController,
	}
}
