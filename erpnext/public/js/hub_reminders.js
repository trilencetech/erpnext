// Payment reminder messages for the Hub's Payment Follow-up page.
// No AI service: ready-written wording in English, Gujarati and Hindi, chosen for each customer's
// situation and filled with their own figures. The person sending can edit the text before sending.
(function () {
	var TYPES = [
		{ key: "gentle", label: "Gentle reminder" },
		{ key: "part_paid", label: "Thanks for part payment · balance due" },
		{ key: "firm", label: "Firm reminder (90+ days)" },
		{ key: "final", label: "Final notice (180+ days)" },
		{ key: "promise_upcoming", label: "Promised payment coming up" },
		{ key: "promise_today", label: "Promised payment due today" },
		{ key: "promise_broken", label: "Missed promise" },
	];
	var LANGS = [
		{ key: "en", label: "English" },
		{ key: "gu", label: "ગુજરાતી" },
		{ key: "hi", label: "हिन्दी" },
	];

	// {name} {company} {amt} {bills} {oldest} {age} {last_amt} {last_date} {promise} {note_date}
	// {bills_part} and {last_pay_part} are filled from the PARTS below (empty when there is nothing to say)
	var T = {
		en: {
			gentle: "Dear {name},\n\nGreetings from {company}.\nThis is a gentle reminder that an amount of {amt} is pending in your account{bills_part}.\nWe request you to kindly arrange the payment at your earliest convenience.\nPlease ignore this message if the payment has already been made.",
			part_paid: "Dear {name},\n\nThank you for your payment of {last_amt} received on {last_date}.\nA balance of {amt} is still pending in your account{bills_part}.\nKindly arrange the remaining payment at the earliest.",
			firm: "Dear {name},\n\nThis is a reminder from {company} about your outstanding balance of {amt}{bills_part}.\nThe oldest bill is now {age} days old{last_pay_part}.\nWe request you to clear the dues within the next 7 days.\nPlease call us if there is any query about the bills.",
			final: "Dear {name},\n\nDespite our earlier reminders, your balance of {amt} with {company} remains unpaid. The oldest bill, dated {oldest}, is now {age} days old.\nWe request you to settle the full amount within 7 days, failing which we will be unable to continue supplies on credit.\nPlease contact us immediately if you have already paid or would like to discuss.",
			promise_upcoming: "Dear {name},\n\nThis is a friendly reminder of the payment of {amt} you have promised for {promise}.\nThank you for your cooperation.",
			promise_today: "Dear {name},\n\nAs discussed, you had promised to pay the pending amount of {amt} today ({promise}).\nKindly arrange the payment today and share the transaction details with us.",
			promise_broken: "Dear {name},\n\nAs per our conversation on {note_date}, you had promised to clear the payment by {promise}, but we have not received it yet.\nYour outstanding balance is {amt}{bills_part}.\nKindly arrange the payment immediately and let us know the date of transfer.",
			sign: "\n\nThank you,\n{company}",
			bills_part: " against {bills} bill{s}, the oldest dated {oldest}",
			last_pay_yes: ", and we have not received any payment since {last_date}",
			last_pay_no: ", and no payment has been received yet",
		},
		gu: {
			gentle: "આદરણીય {name},\n\n{company} તરફથી નમસ્કાર.\nઆપના ખાતામાં {amt} ની રકમ બાકી છે{bills_part}.\nકૃપા કરીને વહેલી તકે ચુકવણી કરવા વિનંતી.\nજો ચુકવણી થઈ ગઈ હોય તો આ સંદેશ અવગણશો.",
			part_paid: "આદરણીય {name},\n\nતા. {last_date} ના રોજ મળેલ {last_amt} ની ચુકવણી બદલ આભાર.\nઆપના ખાતામાં હજુ {amt} ની રકમ બાકી છે{bills_part}.\nકૃપા કરીને બાકીની રકમ વહેલી તકે ચૂકવવા વિનંતી.",
			firm: "આદરણીય {name},\n\n{company} તરફથી આપના ખાતામાં બાકી {amt} ની રકમ અંગે યાદ અપાવીએ છીએ{bills_part}.\nસૌથી જૂનું બિલ હવે {age} દિવસ જૂનું છે{last_pay_part}.\nકૃપા કરીને આગામી 7 દિવસમાં બાકી રકમ ચૂકવવા વિનંતી.\nબિલ અંગે કોઈ પ્રશ્ન હોય તો અમને ફોન કરશો.",
			final: "આદરણીય {name},\n\nઅગાઉ યાદ અપાવવા છતાં {company} સાથે આપના ખાતામાં {amt} ની રકમ હજુ બાકી છે. તા. {oldest} નું સૌથી જૂનું બિલ હવે {age} દિવસ જૂનું છે.\nકૃપા કરીને 7 દિવસમાં પૂરી રકમ ચૂકવવા વિનંતી, અન્યથા અમે ઉધાર પર માલ મોકલી શકીશું નહીં.\nજો ચુકવણી થઈ ગઈ હોય અથવા કોઈ વાત કરવી હોય તો તરત અમારો સંપર્ક કરશો.",
			promise_upcoming: "આદરણીય {name},\n\nઆપે તા. {promise} ના રોજ {amt} ની ચુકવણી કરવાનું જણાવેલ છે, તેની યાદ અપાવીએ છીએ.\nઆપના સહકાર બદલ આભાર.",
			promise_today: "આદરણીય {name},\n\nઅમારી વાતચીત મુજબ આપે આજે (તા. {promise}) બાકી {amt} ની ચુકવણી કરવાનું જણાવ્યું હતું.\nકૃપા કરીને આજે ચુકવણી કરી તેની વિગત અમને મોકલશો.",
			promise_broken: "આદરણીય {name},\n\nતા. {note_date} ની અમારી વાતચીત મુજબ આપે તા. {promise} સુધીમાં ચુકવણી કરવાનું જણાવ્યું હતું, જે હજુ મળેલ નથી.\nઆપના ખાતામાં {amt} ની રકમ બાકી છે{bills_part}.\nકૃપા કરીને તરત ચુકવણી કરી ટ્રાન્સફરની તારીખ જણાવશો.",
			sign: "\n\nઆભાર,\n{company}",
			bills_part: " ({bills} બિલ, સૌથી જૂનું બિલ તા. {oldest})",
			last_pay_yes: " અને તા. {last_date} પછી કોઈ ચુકવણી મળેલ નથી",
			last_pay_no: " અને હજુ સુધી કોઈ ચુકવણી મળેલ નથી",
		},
		hi: {
			gentle: "आदरणीय {name},\n\n{company} की ओर से नमस्कार।\nआपके खाते में {amt} की राशि बकाया है{bills_part}।\nकृपया जल्द से जल्द भुगतान करने का कष्ट करें।\nयदि भुगतान हो चुका है तो इस संदेश को अनदेखा करें।",
			part_paid: "आदरणीय {name},\n\nदिनांक {last_date} को प्राप्त {last_amt} के भुगतान के लिए धन्यवाद।\nआपके खाते में अभी भी {amt} की राशि बकाया है{bills_part}।\nकृपया शेष राशि का भुगतान जल्द से जल्द करें।",
			firm: "आदरणीय {name},\n\n{company} की ओर से आपके खाते में बकाया {amt} की राशि के बारे में याद दिलाना चाहते हैं{bills_part}।\nसबसे पुराना बिल अब {age} दिन पुराना है{last_pay_part}।\nकृपया अगले 7 दिनों में बकाया राशि का भुगतान करें।\nबिल के बारे में कोई प्रश्न हो तो हमें फ़ोन करें।",
			final: "आदरणीय {name},\n\nपहले याद दिलाने के बावजूद {company} के साथ आपके खाते में {amt} की राशि अभी भी बकाया है। दिनांक {oldest} का सबसे पुराना बिल अब {age} दिन पुराना है।\nकृपया 7 दिनों के भीतर पूरी राशि का भुगतान करें, अन्यथा हम उधार पर माल नहीं भेज पाएंगे।\nयदि भुगतान हो चुका है या आप बात करना चाहते हैं तो तुरंत हमसे संपर्क करें।",
			promise_upcoming: "आदरणीय {name},\n\nआपने दिनांक {promise} को {amt} का भुगतान करने का वादा किया है, उसकी याद दिलाना चाहते हैं।\nआपके सहयोग के लिए धन्यवाद।",
			promise_today: "आदरणीय {name},\n\nहमारी बातचीत के अनुसार आपने आज (दिनांक {promise}) बकाया {amt} का भुगतान करने का वादा किया था।\nकृपया आज भुगतान करके उसका विवरण हमें भेजें।",
			promise_broken: "आदरणीय {name},\n\nदिनांक {note_date} की हमारी बातचीत के अनुसार आपने दिनांक {promise} तक भुगतान करने का वादा किया था, जो अभी तक प्राप्त नहीं हुआ है।\nआपके खाते में {amt} की राशि बकाया है{bills_part}।\nकृपया तुरंत भुगतान करें और ट्रांसफर की तारीख बताएं।",
			sign: "\n\nधन्यवाद,\n{company}",
			bills_part: " ({bills} बिल, सबसे पुराना बिल दिनांक {oldest})",
			last_pay_yes: " और दिनांक {last_date} के बाद कोई भुगतान प्राप्त नहीं हुआ है",
			last_pay_no: " और अभी तक कोई भुगतान प्राप्त नहीं हुआ है",
		},
	};

	function fill(text, v) {
		return text.replace(/\{(\w+)\}/g, function (m, k) { return v[k] != null ? v[k] : ""; });
	}

	// the message that fits the customer's situation best
	function suggest(r, today) {
		var n = r.note || {};
		if (n.promise && r.reminder === "due") return n.promise === today ? "promise_today" : "promise_broken";
		if (n.promise && r.reminder === "waiting") return "promise_upcoming";
		if (r.oldest_age >= 180) return "final";
		if (r.oldest_age >= 90) return "firm";
		if (r.last_receipt) return "part_paid";
		return "gentle";
	}

	// types that make sense for this customer (a promise message needs a promise, thanks needs a payment)
	function available(r) {
		var n = r.note || {};
		return TYPES.filter(function (t) {
			if (t.key === "part_paid") return !!r.last_receipt;
			if (t.key.indexOf("promise_") === 0) return !!n.promise;
			return true;
		});
	}

	function build(r, type, lang, ctx) {
		var L = T[lang] || T.en, n = r.note || {};
		var v = {
			name: r.customer_name || r.customer,
			company: ctx.company,
			amt: ctx.money(r.outstanding),
			bills: r.bills,
			s: r.bills === 1 ? "" : "s",
			oldest: ctx.date(r.oldest),
			age: r.oldest_age,
			last_amt: r.last_receipt_amount != null ? ctx.money(r.last_receipt_amount) : "",
			last_date: ctx.date(r.last_receipt),
			promise: ctx.date(n.promise),
			note_date: ctx.date(n.when),
		};
		v.bills_part = r.bills && r.oldest ? fill(L.bills_part, v) : "";
		v.last_pay_part = r.last_receipt ? fill(L.last_pay_yes, v) : fill(L.last_pay_no, v);
		var body = fill(L[type] || L.gentle, v) + fill(L.sign, v);
		if (ctx.phone) body += "\n📞 " + ctx.phone;
		return body;
	}

	window.HubReminders = { TYPES: TYPES, LANGS: LANGS, suggest: suggest, available: available, build: build };
})();
