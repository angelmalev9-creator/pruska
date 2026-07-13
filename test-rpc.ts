import fetch from "node-fetch";

async function test() {
  const addr = "6BNVN3xDypMBuMTNYihiNFevmdYJryfkiWS9TMjH7R2o";
  const url = "https://api.mainnet-beta.solana.com";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getAccountInfo",
        params: [addr, { encoding: "jsonParsed" }]
      })
    });
    console.log("Account info:", await res.text());
  } catch (e: any) {
    console.log("Error:", e.message);
  }
}

test();
