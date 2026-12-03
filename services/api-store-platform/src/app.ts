import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { errorHandler } from './middleware/errorHandler'
import ProductController from './apis/api.controller'
import CustomerController from './apis/customer/api.controller'
import CustomerRoutes from './apis/customer/api.routes'
import SupplierController from './apis/supplier/api.controller'
import SupplierRoutes from './apis/supplier/api.routes'
import ProjectController from './apis/project/api.controller'
import ProjectRoutes from './apis/project/api.routes'
import CategoryController from './apis/category/api.controller'
import CategoryRoutes from './apis/category/api.routes'
import PartnerController from './apis/partner/api.controller'
import PartnerRoutes from './apis/partner/api.routes'
import SettingController from './apis/setting/api.controller'
import SettingRoutes from './apis/setting/api.routes'
import TenantController from './apis/tenant/api.controller'
import TenantRoutes from './apis/tenant/api.routes'
import SellingInvoiceController from './apis/selling-invoice/api.controller'
import SellingInvoiceRoutes from './apis/selling-invoice/api.routes'
import BuyingInvoiceController from './apis/buying-invoice/api.controller'
import BuyingInvoiceRoutes from './apis/buying-invoice/api.routes'
import ReportController from './apis/report/api.controller'
import ReportRoutes from './apis/report/api.routes'
import ProductImportController from './apis/product-import/api.controller'
import ProductImportRoutes from './apis/product-import/api.routes'
import StockCountController from './apis/stock-count/api.controller'
import StockCountRoutes from './apis/stock-count/api.routes'
import StoreRoutes from './apis/api.routes'
import EmployeeController from './apis/employee/api.controller'
import EmployeeRoutes from './apis/employee/api.routes'
import NotificationController from './apis/notification/api.controller'
import NotificationRoutes from './apis/notification/api.routes'
import NewsroomController from './apis/newsroom/api.controller'
import NewsroomRoutes from './apis/newsroom/api.routes'
import BackupController from './apis/backup/api.controller'
import BackupRoutes from './apis/backup/api.routes'
import DocumentController from './shared/documents/documentController'
import { bumpTenantDataVersion } from './shared/backup/dataVersion'
import ProductsMapper from './apis/mappings/ProductsMapper'
import { requestLogger } from './middleware/middleware'

export const createApp = () => {
	const documentController = new DocumentController()
	const productsMapper = new ProductsMapper()

	const productController = new ProductController(
		productsMapper,
		documentController,
	)
	const customerController = new CustomerController(
		documentController,
		productController,
	)

	productController.setCustomerController(customerController)

	const supplierController = new SupplierController(
		documentController,
		productController,
	)

	productController.setSupplierController(supplierController)

	const projectController = new ProjectController(
		documentController,
		productController,
	)

	productController.setProjectController(projectController)

	const categoryController = new CategoryController(documentController)

	productController.setCategoryController(categoryController)

	const partnerController = new PartnerController(
		documentController,
		productController,
	)

	productController.setPartnerController(partnerController)

	const settingController = new SettingController(
		productController,
		documentController,
	)

	productController.setSettingController(settingController)

	const tenantController = new TenantController(documentController)

	const sellingInvoiceController = new SellingInvoiceController(
		documentController,
		productController,
	)

	productController.setSellingInvoiceController(sellingInvoiceController)

	const buyingInvoiceController = new BuyingInvoiceController(
		documentController,
		productController,
	)

	productController.setBuyingInvoiceController(buyingInvoiceController)
	tenantController.setDemoShopControllers({
		productController,
		settingController,
		customerController,
		supplierController,
		buyingInvoiceController,
		sellingInvoiceController,
	})

	const employeeController = new EmployeeController()
	const employeeRoutes = new EmployeeRoutes(
		employeeController,
		productController,
	)
	const customerRoutes = new CustomerRoutes(
		customerController,
		productController,
	)
	const supplierRoutes = new SupplierRoutes(
		supplierController,
		productController,
	)
	const projectRoutes = new ProjectRoutes(projectController, productController)
	const categoryRoutes = new CategoryRoutes(
		categoryController,
		productController,
	)
	const partnerRoutes = new PartnerRoutes(partnerController, productController)
	const settingRoutes = new SettingRoutes(settingController, productController)
	const tenantRoutes = new TenantRoutes(tenantController, productController)
	const sellingInvoiceRoutes = new SellingInvoiceRoutes(
		sellingInvoiceController,
		productController,
	)
	const buyingInvoiceRoutes = new BuyingInvoiceRoutes(
		buyingInvoiceController,
		productController,
	)
	const reportController = new ReportController(documentController)
	const reportRoutes = new ReportRoutes(reportController, productController)
	const productImportController = new ProductImportController(productController)
	const productImportRoutes = new ProductImportRoutes(
		productImportController,
		productController,
	)
	const stockCountRoutes = new StockCountRoutes(
		new StockCountController(),
		productController,
	)
	const storeRoutes = new StoreRoutes(productController)
	const notificationController = new NotificationController()
	const notificationRoutes = new NotificationRoutes(
		notificationController,
		productController,
	)
	const newsroomController = new NewsroomController()
	const newsroomRoutes = new NewsroomRoutes(
		newsroomController,
		productController,
	)
	const backupRoutes = new BackupRoutes(
		new BackupController(),
		productController,
	)
	const app = express()

	const jsonParser = express.json({ limit: '100kb' })
	const extractJsonParser = express.json({ limit: '12mb' })
	const productImportJsonParser = express.json({ limit: '45mb' })
	const invoiceSettingsJsonParser = express.json({ limit: '4mb' })
	const paymentImageJsonParser = express.json({ limit: '17mb' })

	app.use((req, res, next) => {
		if (req.path.includes('/buying-invoices/extract')) {
			return extractJsonParser(req, res, next)
		}

		if (req.path.includes('/product-import/parse')) {
			return productImportJsonParser(req, res, next)
		}

		if (req.path.includes('/invoice-settings')) {
			return invoiceSettingsJsonParser(req, res, next)
		}

		if (req.path.includes('/tenants/subscription-payment')) {
			// Up to 10 images, each about 1.6MB once written as a data URL.
			return paymentImageJsonParser(req, res, next)
		}

		if (req.path.includes('/newsroom')) {
			// note: 12mb covers ~8 screenshots at 1.2MB (base64). Upgrade: object storage.
			return extractJsonParser(req, res, next)
		}

		return jsonParser(req, res, next)
	})

	app.use(cookieParser())
	app.use(bumpTenantDataVersion)

	app.use(requestLogger)

	app.use(
		cors({
			origin: process.env.FRONTEND_URL || 'http://localhost:3000',
			credentials: true,
		}),
	)

	employeeRoutes.setRoutes(app)
	customerRoutes.setRoutes(app)
	supplierRoutes.setRoutes(app)
	projectRoutes.setRoutes(app)
	categoryRoutes.setRoutes(app)
	partnerRoutes.setRoutes(app)
	settingRoutes.setRoutes(app)
	sellingInvoiceRoutes.setRoutes(app)
	buyingInvoiceRoutes.setRoutes(app)
	reportRoutes.setRoutes(app)
	productImportRoutes.setRoutes(app)
	stockCountRoutes.setRoutes(app)
	notificationRoutes.setRoutes(app)
	newsroomRoutes.setRoutes(app)
	backupRoutes.setRoutes(app)
	storeRoutes.setRoutes(app)
	tenantRoutes.setRoutes(app)

	app.use(errorHandler)

	return app
}
