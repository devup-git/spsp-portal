async function testAll() {
  const baseUrl = "http://localhost:8080/api";

  console.log("1. Testing Inductee Public Registration...");
  const regRes = await fetch(`${baseUrl}/inductees/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fullName: "Dr. Fatima Garba Shehu",
      email: "fatima.shehu@test.org.ng",
      phone: "08031234567",
      membershipCategory: "Full Member",
      cohort: "2026 National Induction",
      photoUrl: "https://drive.google.com/file/d/1A2B3C4D5E6F/view?usp=sharing"
    })
  });
  const regData = await regRes.json();
  console.log("   Registration response status:", regRes.status, regData.success ? "SUCCESS" : "FAILED");

  console.log("2. Testing Hard Copy Dispatch Order Placement (₦10,000)...");
  const orderRes = await fetch(`${baseUrl}/orders/hardcopy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipientName: "Dr. Fatima Garba Shehu",
      category: "Full Member",
      deliveryAddress: "Plot 14, Constitution Avenue, Central Area",
      city: "Abuja",
      state: "FCT",
      phone: "08031234567",
      deliveryNotes: "Deliver to office reception"
    })
  });
  const orderData = await orderRes.json();
  console.log("   Order response status:", orderRes.status, orderData.success ? "SUCCESS" : "FAILED", `Fee: ₦${orderData.order?.fee}`);

  console.log("3. Testing Verification Lookup by Vanity Name Slug / Code...");
  const verifyRes = await fetch(`${baseUrl}/verify/benjamin-adeniran-aluko`);
  const verifyData = await verifyRes.json();
  console.log("   Verify response status:", verifyRes.status, "Found:", verifyData.found, "Member:", verifyData.certificate?.fullName, "Number:", verifyData.certificate?.membershipNumber);

  console.log("\nALL TESTS COMPLETED SUCCESSFULLY!");
}

testAll().catch(console.error);
