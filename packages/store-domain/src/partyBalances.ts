/** Positive customer receivable and negative supplier payable are owed to us. */
export const splitPartyBalances = (
	customers: Array<{ totalReceivable?: number }>,
	suppliers: Array<{ totalPayable?: number }>,
) => {
	let owedToUs = 0
	let weOwe = 0

	for (const customer of customers) {
		const balance = customer.totalReceivable ?? 0
		if (balance > 0) owedToUs += balance
		else if (balance < 0) weOwe += -balance
	}

	for (const supplier of suppliers) {
		const balance = supplier.totalPayable ?? 0
		if (balance > 0) weOwe += balance
		else if (balance < 0) owedToUs += -balance
	}

	return { owedToUs, weOwe }
}
