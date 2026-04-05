import fetch from "node-fetch";
import 'dotenv/config';

const SHOP = process.env.SHOP;
const TOKEN = process.env.TOKEN;
const API_VERSION = "2024-10";

const URL = `https://${SHOP}/admin/api/${API_VERSION}/graphql.json`;

// 🔥 MAIN
async function run() {
  console.log("🚀 Iniciando limpieza...\n");

  let hasNextPage = true;
  let cursor = null;

  while (hasNextPage) {
    const data = await fetchProducts(cursor);
    const products = data.products.edges;

    console.log(`📦 Productos traídos: ${products.length}`);

    for (const p of products) {
      const product = p.node;
      const metafield = product.metafield;

      console.log("\n=====================");
      console.log(`🔎 Producto: ${product.title}`);
      console.log("🆔 PRODUCT ID:", product.id);
      console.log("📅 RAW VALUE:", JSON.stringify(metafield?.value));

      // 🔥 FILTRO REAL
      if (
        !metafield ||
        !metafield.value ||
        metafield.value.trim() === "" ||
        metafield.value === "null"
      ) {
        console.log("⏭️ Metafield vacío → ignorado");
        continue;
      }

      const expiresAt = new Date(metafield.value);
      const now = new Date();

      console.log("⏱️ Expira en:", expiresAt.toISOString());
      console.log("🕒 Ahora es:", now.toISOString());

      if (expiresAt < now) {
        console.log("⏰ Oferta EXPIRADA → limpiando...");

        // 💸 quitar descuento
        const variantsToUpdate = product.variants.edges
        .map((v) => v.node)
        .filter((v) => v.compareAtPrice);

        console.log("🧠 Variants a actualizar:", variantsToUpdate.length);

        if (variantsToUpdate.length > 0) {
        await removeComparePrice(product.id, variantsToUpdate);
        }

        // 🗑️ eliminar metafield
        await deleteMetafield(product.id);

      } else {
        console.log("✅ Oferta activa");
      }
    }

    hasNextPage = data.products.pageInfo.hasNextPage;
    cursor = data.products.pageInfo.endCursor;
  }

  console.log("\n✅ Limpieza terminada");
}

// 🔎 QUERY
async function fetchProducts(cursor) {
  const query = `
    {
      products(first: 50, query: "metafield:custom.fecha_fin_oferta:*"${
        cursor ? `, after: "${cursor}"` : ""
      }) {
        edges {
          node {
            id
            title
            metafield(namespace: "custom", key: "fecha_fin_oferta") {
              id
              value
            }
            variants(first: 10) {
              edges {
                node {
                  id
                  compareAtPrice
                }
              }
            }
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  `;

  const res = await fetch(URL, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });

  const json = await res.json();

  if (json.errors) {
    console.error("❌ Error GraphQL:", json.errors);
    throw new Error("GraphQL failed");
  }

  return json.data;
}

// 💸 quitar descuento
async function removeComparePrice(productId, variants) {
  const mutation = `
    mutation {
      productVariantsBulkUpdate(
        productId: "${productId}",
        variants: [
          ${variants
            .map(
              (v) => `
            {
              id: "${v.id}",
              compareAtPrice: null
            }
          `
            )
            .join(",")}
        ]
      ) {
        productVariants {
          id
          compareAtPrice
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const res = await fetch(URL, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: mutation }),
  });

  const json = await res.json();

  console.log("🧾 BULK UPDATE RESPONSE:", JSON.stringify(json, null, 2));

  if (json.data?.productVariantsBulkUpdate?.userErrors?.length > 0) {
    console.log("❌ Error quitando compare_at_price:", json.data.productVariantsBulkUpdate.userErrors);
  } else {
    console.log("💥 compare_at_price eliminado (bulk)");
  }
}

// 🗑️ eliminar metafield (FIX GID)
async function deleteMetafield(productId) {
  const formattedId = productId.startsWith("gid://")
    ? productId
    : `gid://shopify/Product/${productId}`;

  console.log("🧠 FORMATTED OWNER ID:", formattedId);

  const mutation = `
    mutation {
      metafieldsDelete(
        metafields: [
          {
            ownerId: "${formattedId}",
            namespace: "custom",
            key: "fecha_fin_oferta"
          }
        ]
      ) {
        deletedMetafields {
          key
          namespace
          ownerId
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const res = await fetch(URL, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: mutation }),
  });

  const json = await res.json();

  console.log("🧾 DELETE RESPONSE:", JSON.stringify(json, null, 2));

  if (json.errors) {
    console.log("❌ GraphQL ERROR:", json.errors);
  }

  if (json.data?.metafieldsDelete?.userErrors?.length > 0) {
    console.log("❌ Error eliminando metafield:", json.data.metafieldsDelete.userErrors);
  } else if (json.data?.metafieldsDelete?.deletedMetafields?.length > 0) {
    console.log("🗑️ metafield eliminado correctamente");
  } else {
    console.log("⚠️ No se eliminó");
  }
}

// ▶️ RUN
run();