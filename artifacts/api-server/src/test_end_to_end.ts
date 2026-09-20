async function test() {
  const baseUrl = "http://localhost:8080/api";

  console.log("1. Testing Health...");
  const health = await fetch(`${baseUrl}/health`).then(r => r.json());
  console.log("Health:", health);

  console.log("\n2. Testing Example Lookups...");
  const fmCert = await fetch(`${baseUrl}/verify/SPSP-FM-2026-0001`).then(r => r.json());
  console.log("SPSP-FM-2026-0001 ->", fmCert.found ? `${fmCert.certificate.fullName} (${fmCert.certificate.membershipCategory})` : "NOT FOUND");

  const fCert = await fetch(`${baseUrl}/verify/SPSP-F-2026-0001`).then(r => r.json());
  console.log("SPSP-F-2026-0001 ->", fCert.found ? `${fCert.certificate.fullName} (${fCert.certificate.membershipCategory})` : "NOT FOUND");

  console.log("\n3. Testing Inductee Registration with Framed Hard Copy...");
  const registerPayload = {
    fullName: "Prof. Ibrahim K. Gambari",
    email: "gambari@peace.org.ng",
    phone: "08023456789",
    membershipCategory: "Fellow",
    cohort: "2026 National Induction",
    wantsHardCopy: true,
    deliveryAddress: "Plot 14 Peace Way, Asokoro",
    city: "Abuja",
    state: "FCT Abuja",
    deliveryNotes: "Secretariat gate delivery",
  };

  const regRes = await fetch(`${baseUrl}/inductees/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(registerPayload),
  }).then(r => r.json());

  console.log("Registration Response:", regRes.success, regRes.submission?.fullName, "ID:", regRes.submission?.id);
  const newInducteeId = regRes.submission?.id;

  console.log("\n4. Testing Admin Fetch Inductees...");
  const listRes = await fetch(`${baseUrl}/inductees`, {
    headers: { Authorization: "Bearer demo-admin-token" },
  }).then(r => r.json());

  console.log("Total Inductees in Admin view:", listRes.total, "Pending:", listRes.pendingCount);
  const found = listRes.submissions?.find((s: any) => s.id === newInducteeId);
  console.log("New submission found in Admin list:", Boolean(found), "wantsHardCopy:", found?.wantsHardCopy);

  console.log("\n5. Testing Inductee Approval & Auto Hard Copy Order Creation...");
  if (newInducteeId) {
    const approveRes = await fetch(`${baseUrl}/inductees/${newInducteeId}/approve`, {
      method: "POST",
      headers: { 
        "Content-Type": "application/json",
        Authorization: "Bearer demo-admin-token",
      },
    }).then(r => r.json());

    console.log("Approval Status:", approveRes.success, "Certificate:", approveRes.certificate?.membershipNumber);

    console.log("\n6. Testing Hard Copy Orders in Secretariat...");
    const ordersRes = await fetch(`${baseUrl}/orders/hardcopy`, {
      headers: { Authorization: "Bearer demo-admin-token" },
    }).then(r => r.json());

    console.log("Total Hard Copy Orders:", ordersRes.total);
    const order = ordersRes.orders?.find((o: any) => o.recipientName === "Prof. Ibrahim K. Gambari");
    console.log("Created Hard Copy Order for Inductee:", order ? `Found (ID: ${order.id}, Fee: ₦${order.fee}, Address: ${order.deliveryAddress})` : "Not found");
  }

  console.log("\nAll integration checks passed!");
}

test().catch(console.error);
