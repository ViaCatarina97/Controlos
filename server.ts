import express from "express";
import http from "http";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";

// Robust numeric sanitizer to handle various numeric and currency formats (eg. European, standard)
function sanitizeHaviValue(val: any): number {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  
  let str = String(val).trim();
  
  // Remove currency markers
  str = str.replace(/EUR|€/gi, '').trim();
  
  // Count occurrences of points and commas
  const dots = (str.match(/\./g) || []).length;
  const commas = (str.match(/,/g) || []).length;
  
  if (dots === 1 && commas === 0) {
    return parseFloat(str) || 0;
  }
  if (commas === 1 && dots === 0) {
    return parseFloat(str.replace(',', '.')) || 0;
  }
  
  if (commas === 1 && dots >= 1) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (dots === 1 && commas >= 1) {
    str = str.replace(/,/g, '');
  } else {
    const lastCommaIdx = str.lastIndexOf(',');
    const lastDotIdx = str.lastIndexOf('.');
    if (lastCommaIdx > lastDotIdx) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else if (lastDotIdx > lastCommaIdx) {
      str = str.replace(/,/g, '');
    }
  }
  
  const clean = str.replace(/[^\d.-]/g, '');
  return parseFloat(clean) || 0;
}

function cleanGroupName(name: string): string {
  if (!name) return "";
  return name.replace(/^[\d\s.\-_/\\]+/, '').trim();
}

async function generateContentViaFetch(modelName: string, params: any) {
  // @ts-ignore
  const apiKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY : null) || process.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.API_KEY || "";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
  
  let contentsPayload: any = [];
  if (typeof params.contents === 'string') {
    contentsPayload = [{ parts: [{ text: params.contents }] }];
  } else if (Array.isArray(params.contents)) {
    const parts = params.contents.map((part: any) => {
      if (typeof part === 'string') return { text: part };
      return part;
    });
    contentsPayload = [{ parts }];
  } else if (params.contents && typeof params.contents === 'object') {
    if (Array.isArray(params.contents.parts)) {
      contentsPayload = [{ parts: params.contents.parts }];
    } else {
      contentsPayload = [params.contents];
    }
  }

  const generationConfig: any = {};
  if (params.config) {
    if (params.config.responseMimeType) {
      generationConfig.responseMimeType = params.config.responseMimeType;
    }
    if (params.config.responseSchema) {
      generationConfig.responseSchema = params.config.responseSchema;
    }
    if (params.config.temperature !== undefined) {
      generationConfig.temperature = params.config.temperature;
    }
    if (params.config.systemInstruction) {
      generationConfig.systemInstruction = {
        parts: [{ text: params.config.systemInstruction }]
      };
    }
  }

  const payload = {
    contents: contentsPayload,
    generationConfig
  };

  console.log(`[Gemini Fetch Fallback] Sending REST request to ${modelName} with apiKey length ${apiKey.length} using x-goog-api-key header...`);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'User-Agent': 'aistudio-build'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`[Gemini Fetch Fallback] Error response from ${modelName}:`, errorText);
    throw new Error(`REST API error: ${response.status} - ${errorText}`);
  }

  const data = await response.json();
  const textVal = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return {
    text: textVal,
    candidates: data.candidates,
    rawResponse: data
  };
}

/**
 * Handles calling Gemini with exponential backoff retry on transient/capacity errors.
 * It is forced to use the direct fetch REST protocol via generateContentViaFetch, which exclusively
 * uses the API Key (passed in the x-goog-api-key header) and completely excludes any Authorization headers.
 * This guarantees we never trigger standard Google SDK automatic OAuth / environment credential resolution.
 */
async function generateContentWithFallbackAndRetry(ai: any, params: any) {
  const modelsToTry = [params.model, 'gemini-flash-latest', 'gemini-3.1-flash-lite'].filter(Boolean);
  let lastError: any = null;

  console.log(`[Gemini API] Dispatching request via direct REST protocol to ensure clean API key handling.`);
  for (const modelName of modelsToTry) {
    try {
      const response = await generateContentViaFetch(modelName, params);
      return response; // Success!
    } catch (err: any) {
      lastError = err;
      console.warn(`[Gemini API] Direct fetch with model ${modelName} failed:`, err?.message || String(err));
    }
  }

  throw lastError || new Error("Failed to process with direct fetch");
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "50mb" }));

  // API route for extracting invoice PDF details using Gemini
  app.post(["/api/process-invoice", "/process-invoice"], async (req, res) => {
    try {
      const { fileBase64, mimeType } = req.body;
      if (!fileBase64) {
        console.error("[Invoice API] Error: Missing file base64 data");
        return res.status(400).json({ error: "Missing file base64 data" });
      }

      console.log(`[Invoice API] Processing invoice PDF. base64 size: ${fileBase64.length} bytes, mimeType: ${mimeType}`);

      // @ts-ignore
      const apiKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY : null) || process.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.API_KEY || "";
      if (!apiKey) {
        console.error("[Invoice API] Error: API Key not configured (process.env.GEMINI_API_KEY/API_KEY is empty)");
        return res.status(401).json({ error: "AUTH_REQUIRED" });
      }

      const ai = new GoogleGenAI({ apiKey });

      const prompt = `
        Você é um assistente especializado em faturas HAVI Logistics Portugal.
        Analise todo o documento PDF e localize a tabela de título "TOTAL POR GRUPO PRODUTO" ou a tabela de resumo de grupos que se encontra nas últimas páginas do documento (normalmente na penúltima ou última página).
        Esta tabela possui colunas como: "GRUPO PRODUTO", "VALOR LIQ.", "PTO VERDE", "Cont. Embal. Plástico", "VALOR TOTAL".

        REGRAS DE EXTRAÇÃO DE GRUPOS:
        1. Varra a tabela de grupos de produtos linha a linha e extraia todos os grupos listados. Exemplos de itens a extrair:
           - "1 CONGELADOS"
           - "14 FERRAMENTAS & UTENSÍLIOS" (ou "FERRAMENTAS & UTENSILIOS")
           - "17 FARDAS"
           - "19 BULK ALIMENTAR"
           - "2 REFRIGERADOS"
           - "20 BULK PAPEL"
           - "3 SECOS COMIDA"
           - "4 SECOS PAPEL"
           - "5 MANUTENÇÃO & LIMPEZA"
           - "8 PRODUTOS FRESCOS"
           - "9 MANUTENÇÃO & LIMPEZA COMPRAS"
           - Qualquer outra linha descritiva correspondente a grupos de produtos (ex. Secos, Condimentos, etc.).
        2. Para cada um destes grupos descritos acima:
           - Extraia o nome exato ou limpo do grupo em "nome" (pode manter ou remover o índice, ex: "1 CONGELADOS" ou "CONGELADOS"). 
           - Extraia o valor associado sob a coluna "VALOR TOTAL" (última coluna da tabela) em "valor_total_str". Por exemplo, se a linha for "1 CONGELADOS 6.489,07 EUR 10,54 EUR 0,05 EUR 6.499,66 EUR", o valor total é "6.499,66 EUR" ou "6.499,66".

        REGRAS DE EXTRAÇÃO DE TOTAIS (Rodapé da Tabela):
        3. No final da mesma tabela ou na linha que indica o resumo de rodapé "TOTAL":
           - Extraia o valor acumulado correspondente ao "PTO VERDE" (Ponto Verde) e armazene em "ponto_verde_str" (exemplo: "42,25" ou "42,25 EUR" na linha do TOTAL).
           - Extraia o valor acumulado correspondente ao "VALOR TOTAL" e armazene em "total_geral_str" (exemplo: "10.229,64" ou "10.229,64 EUR" na linha do TOTAL).

        REGRAS DE EXTRAÇÃO DE METADADOS DA FATURA:
        4. No início do documento (geralmente primeira página), encontre:
           - O número da fatura ou do documento (normalmente identificado sob "DOCUMENTO", "Fatura Nº" ou "Nº DOCUMENTO:") e preencha "documento". Ex: "ZF2 BW1X/7131331125".
           - A data de emissão do documento (normalmente designada por "DATA DOCUMENTO:" ou "Data da Fatura", no formato DD/MM/AAAA) e preencha "data". Ex: "14/05/2026".

        Por favor, retorne estritamente o formato JSON solicitado nas respostas, sem marcadores adicionais.
        Retorne valores numéricos como string contendo o número formatado tal como se encontra na fatura.
      `;

      console.log("[Invoice API] Sending request to Gemini (with fallback and retry)...");
      const response = await generateContentWithFallbackAndRetry(ai, {
        model: 'gemini-3.5-flash',
        contents: [
          {
            inlineData: {
              mimeType: mimeType || 'application/pdf',
              data: fileBase64,
            },
          },
          prompt
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              documento: { type: Type.STRING },
              data: { type: Type.STRING },
              grupos: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    nome: { type: Type.STRING },
                    valor_total_str: { type: Type.STRING }
                  },
                  required: ["nome", "valor_total_str"]
                }
              },
              ponto_verde_str: { type: Type.STRING },
              total_geral_str: { type: Type.STRING }
            },
            required: ["documento", "data", "grupos", "ponto_verde_str", "total_geral_str"]
          }
        }
      });

      const textOutput = response.text;
      console.log(`[Invoice API] Received raw text output from Gemini: ${textOutput?.substring(0, 1000)}...`);

      if (!textOutput) {
        throw new Error("No text output was returned by the Gemini API.");
      }

      const parsed = JSON.parse(textOutput.trim());
      console.log("[Invoice API] Successfully parsed JSON from Gemini:", JSON.stringify(parsed, null, 2));

      const pvTotal = sanitizeHaviValue(parsed.ponto_verde_str);
      const totalFatura = sanitizeHaviValue(parsed.total_geral_str);
      const mappedGroups = (parsed.grupos || []).map((g: any) => ({
        nome: cleanGroupName(g.nome),
        valor_total: sanitizeHaviValue(g.valor_total_str)
      }));

      console.log(`[Invoice API] Sanitized Ponto Verde: ${pvTotal}, Total Geral: ${totalFatura}, Groups Extracted Count: ${mappedGroups.length}`);

      res.json({
        documento: parsed.documento,
        data: parsed.data,
        ponto_verde_total: pvTotal,
        total_geral_fatura: totalFatura,
        grupos: mappedGroups
      });

    } catch (error: any) {
      console.error("[Invoice API] Server Invoice Processing Error detailed:", error);
      res.status(500).json({ error: error.message || "Failed to process PDF" });
    }
  });

  // API route for extracting delivery PDF totals for MyStore
  app.post(["/api/process-delivery", "/process-delivery"], async (req, res) => {
    try {
      const { fileBase64, mimeType } = req.body;
      if (!fileBase64) {
        console.error("[Delivery API] Error: Missing file base64 data");
        return res.status(400).json({ error: "Missing file base64 data" });
      }

      console.log(`[Delivery API] Processing delivery PDF. base64 size: ${fileBase64.length} bytes, mimeType: ${mimeType}`);

      // @ts-ignore
      const apiKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY : null) || process.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.API_KEY || "";
      if (!apiKey) {
        console.error("[Delivery API] Error: API Key not configured (process.env.GEMINI_API_KEY/API_KEY is empty)");
        return res.status(401).json({ error: "AUTH_REQUIRED" });
      }

      const ai = new GoogleGenAI({ apiKey });

      const prompt = `
        Você é um assistente especializado em conferência de documentos de entrega McDonald's Portugal ("Entrega" ou "Entrega Não Planificada").
        Analise todo o documento PDF e localize a tabela de totais por categoria de custos ou as linhas de totais por área/grupo de mercadorias, normalmente localizadas no final do documento (muitas vezes na página 4 ou rodapé, após a linha "VALOR TOTAL" ou na tabela de distribuição).
        As categorias comumente encontradas são: "COMIDA", "PAPEL", "OPS" (ou "OPERACIONAIS"), "OUTROS" ou "HAPPY MEAL", "MATERIAL ADM".

        Você deve mapear esses valores para as seguintes categorias padrão de custos/tabela MyStore:
        - 'Comida' (representa COMIDA ou alimentos)
        - 'Papel' (representa PAPEL ou embalagens)
        - 'F. Operacionais' (representa OPS, fungíveis operacionais ou despesas de funcionamento)
        - 'Material Adm' (representa MATERIAL ADM ou administrativo)
        - 'Happy Meal' (representa HAPPY MEAL)
        - 'Outros' (representa OUTROS ou de preferência qualquer outra categoria que não caiba nas anteriores)

        Para cada categoria padrão encontrada ou mapeada na folha de entrega, forneça o valor total decimal associado (ex: "8765,83" ou "8.765,83").
        Extraia também o tipo de documento (ex: "Entrega" ou "Entrega Não Planificada") sob a chave "documentName" e a data de fecho ou entrega (ex: "14/05/2026") sob "date" (se encontrar no cabeçalho como "Data da Entrega:" ou similar).
        
        Por favor, retorne estritamente o formato JSON solicitado nas respostas, sem marcadores adicionais.
      `;

      console.log("[Delivery API] Sending request to Gemini (with fallback and retry)...");
      const response = await generateContentWithFallbackAndRetry(ai, {
        model: 'gemini-3.5-flash',
        contents: [
          {
            inlineData: {
              mimeType: mimeType || 'application/pdf',
              data: fileBase64,
            },
          },
          prompt
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              documentName: { type: Type.STRING },
              date: { type: Type.STRING },
              categories: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    categoryName: { type: Type.STRING },
                    totalVal: { type: Type.STRING }
                  },
                  required: ["categoryName", "totalVal"]
                }
              }
            },
            required: ["documentName", "date", "categories"]
          }
        }
      });

      const textOutput = response.text;
      console.log(`[Delivery API] Received raw text output from Gemini: ${textOutput?.substring(0, 1000)}...`);

      if (!textOutput) {
        throw new Error("No text output was returned by the Gemini API.");
      }

      const parsed = JSON.parse(textOutput.trim());
      console.log("[Delivery API] Successfully parsed JSON from Gemini:", JSON.stringify(parsed, null, 2));

      const mappedCategories = (parsed.categories || []).map((c: any) => ({
        categoryName: c.categoryName,
        totalVal: sanitizeHaviValue(c.totalVal)
      }));

      res.json({
        documento: parsed.documentName || "Entrega",
        data: parsed.date || "",
        valores: mappedCategories
      });

    } catch (error: any) {
      console.error("[Delivery API] Server Delivery Processing Error detailed:", error);
      res.status(500).json({ error: error.message || "Failed to process PDF" });
    }
  });

  // API route for extracting credit note details using Gemini
  app.post(["/api/process-credit-note", "/process-credit-note"], async (req, res) => {
    try {
      const { fileBase64, mimeType } = req.body;
      if (!fileBase64) {
        console.error("[Credit Note API] Error: Missing file base64 data");
        return res.status(400).json({ error: "Missing file base64 data" });
      }

      console.log(`[Credit Note API] Processing. base64 size: ${fileBase64.length} bytes, mimeType: ${mimeType}`);

      // @ts-ignore
      const apiKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY : null) || process.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.API_KEY || "";
      if (!apiKey) {
        console.error("[Credit Note API] Error: API Key not configured");
        return res.status(401).json({ error: "AUTH_REQUIRED" });
      }

      const ai = new GoogleGenAI({ apiKey });

      const prompt = `
        Você é um assistente especializado em faturas e notas de crédito da HAVI Logistics Portugal para os restaurantes McDonald's Portugal.
        Analise a nota de crédito em anexo e extraia as seguintes informações:
        
        1. "No DOCUMENTO" / "Nº DOCUMENTO": geralmente no cabeçalho ou tabelas, ex: "ZG2 BW8X/7138467625".
        2. "DATA DOCUMENTO": a data do documento ex: "22/05/2026". Retorne no formato AAAA-MM-DD (ISO).
        3. "TOTAL POR GRUPO PRODUTO" ou "TOTAL POR IVA" ou seção semelhante:
           - Procure o nome do grupo do produto ex: "4 SECOS PAPEL" ou "CONGELADOS". Mapeie ou limpe o nome do grupo do produto.
           - Valor total correspondente a este grupo ou o valor total líquido, ex: "44,55" ou "44,55 EUR".
        4. Artigo/Produto listado na descrição: ex: "CX CHK BM" ou "MOL BIG MAC".
        5. Quantidade: ex: "1,000 BX1" -> extraia o valor "1" ou "1.0".

        Por favor, retorne os dados no formato JSON solicitado.
      `;

      console.log("[Credit Note API] Sending request to Gemini (with fallback and retry)...");
      const response = await generateContentWithFallbackAndRetry(ai, {
        model: 'gemini-3.5-flash',
        contents: [
          {
            inlineData: {
              mimeType: mimeType || 'application/pdf',
              data: fileBase64,
            },
          },
          prompt
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              documentNumber: { type: Type.STRING },
              date: { type: Type.STRING },
              productGroup: { type: Type.STRING },
              totalValue: { type: Type.STRING },
              productName: { type: Type.STRING },
              quantity: { type: Type.STRING }
            },
            required: ["documentNumber", "date", "productGroup", "totalValue", "productName", "quantity"]
          }
        }
      });

      const textOutput = response.text;
      console.log(`[Credit Note API] Received raw text output from Gemini: ${textOutput?.substring(0, 1000)}...`);

      if (!textOutput) {
        throw new Error("No text output was returned by the Gemini API.");
      }

      const parsed = JSON.parse(textOutput.trim());
      
      res.json({
        documentNumber: parsed.documentNumber || "",
        date: parsed.date || "",
        productGroup: parsed.productGroup || "",
        totalValue: sanitizeHaviValue(parsed.totalValue),
        productName: parsed.productName || "",
        quantity: sanitizeHaviValue(parsed.quantity)
      });

    } catch (error: any) {
      console.error("[Credit Note API] Error detailed:", error);
      res.status(500).json({ error: error.message || "Failed to process Credit Note PDF" });
    }
  });

  // API route for extracting Relatório de Operações PDF values (fallback for scanned PDFs)
  app.post(["/api/process-operations-report", "/process-operations-report"], async (req, res) => {
    try {
      const { fileBase64, mimeType } = req.body;
      if (!fileBase64) {
        return res.status(400).json({ error: "Missing file base64 data" });
      }

      // @ts-ignore
      const apiKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY : null) || process.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.API_KEY || "";
      if (!apiKey) {
        return res.status(401).json({ error: "AUTH_REQUIRED" });
      }

      const ai = new GoogleGenAI({ apiKey });

      const prompt = `
        Analise este documento PDF "Relatório de Operações" de um restaurante McDonald's Portugal e extraia os seguintes valores monetários exatos (ignorando colunas de percentagem %):
        1. vendasLiquidasProdutoStr: na secção "Caixa", linha exata "Vendas Liquidas Produto" (valor monetário da coluna principal, não a percentagem nem "Ano Passado" nem "Não Produto").
        2. Na secção "Custo Food / Paper" (colunas "Food" e "Paper", ignorando as colunas "%"):
           - foodStockAberturaStr / paperStockAberturaStr: linha "1-Stock Abertura" (ou "Stock de Abertura")
           - foodStockFechoStr / paperStockFechoStr: linha "4-Stock de Fecho" (ou "Stock de Fecho")
           - foodTotalPerdasStr / paperTotalPerdasStr: linha "10-Total Perdas (=8+9)" (ou "Total Perdas")
           - foodTotalPromosStr / paperTotalPromosStr: linha "13-Total Promos (=11+12)" (ou "Total Promos")
           - foodTotalRefeicoesStr / paperTotalRefeicoesStr: linha "16-Total Refeições (=14+15)" (ou "Total Refeições")
        3. reportPeriod: período do relatório (ex: "01/11/2026 - 30/11/2026").
        Devolva estritamente em JSON com os valores numéricos em texto tal como constam no relatório.
      `;

      const response = await generateContentWithFallbackAndRetry(ai, {
        model: 'gemini-3.5-flash',
        contents: [
          {
            inlineData: {
              mimeType: mimeType || 'application/pdf',
              data: fileBase64,
            },
          },
          prompt,
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reportPeriod: { type: Type.STRING },
              vendasLiquidasProdutoStr: { type: Type.STRING },
              foodStockAberturaStr: { type: Type.STRING },
              foodTotalPerdasStr: { type: Type.STRING },
              foodTotalRefeicoesStr: { type: Type.STRING },
              foodTotalPromosStr: { type: Type.STRING },
              foodStockFechoStr: { type: Type.STRING },
              paperStockAberturaStr: { type: Type.STRING },
              paperTotalPerdasStr: { type: Type.STRING },
              paperTotalRefeicoesStr: { type: Type.STRING },
              paperTotalPromosStr: { type: Type.STRING },
              paperStockFechoStr: { type: Type.STRING },
            },
          },
        },
      });

      const textOutput = response.text;
      if (!textOutput) {
        throw new Error("No text output was returned by the Gemini API.");
      }

      const parsed = JSON.parse(textOutput.trim());
      const optVal = (s?: string) => (s && s.trim() ? sanitizeHaviValue(s) : undefined);

      res.json({
        reportPeriod: parsed.reportPeriod || "",
        vendasMes: optVal(parsed.vendasLiquidasProdutoStr),
        invInicialComida: optVal(parsed.foodStockAberturaStr),
        perdasComida: optVal(parsed.foodTotalPerdasStr),
        refeicoesComida: optVal(parsed.foodTotalRefeicoesStr),
        promoComida: optVal(parsed.foodTotalPromosStr),
        invFinalComida: optVal(parsed.foodStockFechoStr),
        invInicialPapel: optVal(parsed.paperStockAberturaStr),
        perdasPapel: optVal(parsed.paperTotalPerdasStr),
        refeicoesPapel: optVal(parsed.paperTotalRefeicoesStr),
        promoPapel: optVal(parsed.paperTotalPromosStr),
        invFinalPapel: optVal(parsed.paperStockFechoStr),
      });
    } catch (error: any) {
      console.error("[Operations Report API] Error detailed:", error);
      res.status(500).json({ error: error.message || "Failed to process Operations Report PDF" });
    }
  });

  // API route for extracting "Objetivos do mês" portal table from a screenshot/print
  app.post(["/api/process-objectives-image", "/process-objectives-image"], async (req, res) => {
    try {
      const { fileBase64, mimeType } = req.body;
      if (!fileBase64) {
        return res.status(400).json({ error: "Missing image base64 data" });
      }

      // @ts-ignore
      const apiKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.GEMINI_API_KEY : null) || process.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.API_KEY || "";
      if (!apiKey) {
        return res.status(401).json({ error: "AUTH_REQUIRED" });
      }

      const ai = new GoogleGenAI({ apiKey });

      const parseOptionalNumber = (raw: unknown): number | null => {
        if (raw === null || raw === undefined) return null;
        const text = String(raw).trim();
        if (!text || text === '—' || text === '-' || /n[aã]o\s*conta/i.test(text)) return null;
        const clean = text.replace(/€/g, '').replace(/%/g, '').trim();
        if (!clean || !/\d/.test(clean)) return null;
        return sanitizeHaviValue(clean);
      };

      const prompt = `
        Analise esta imagem (print/captura de ecrã) da tabela "Objetivos do mês" do portal de supervisores de um restaurante McDonald's Portugal.
        A tabela tem normalmente as colunas: TEMA, OBJETIVO, RESULTADO, CLASSIFICAÇÃO, PONTOS POSSÍVEIS.

        Para CADA linha de KPI da tabela, extraia com máxima precisão:
        - "tema": nome exato do tema/KPI (ex.: "MDO", "Qualitativo", "R2P Dia", "R2P HP", "Turnover", "AOLs", "Delivery R Time", "Staffing", "Delivery Exatidão", "OPS", "Delivery C Sat", "Perdas", "Delivery T Time", "Extras", "Food", "OCM Rest", "Paper", "Projeções").
        - "objetivoStr": valor da coluna OBJETIVO (ex.: "23,40", "75", "18,5", "185", "4,5"). Se aparecer "—", "-", vazio ou sem valor numérico, devolva "".
        - "pontosPossiveisStr": valor numérico da coluna PONTOS POSSÍVEIS (ex.: "50", "100", "25", "75"). Se aparecer "não conta", "N/A" ou "0", devolva "0".
        - "resultadoStr": valor da coluna RESULTADO se visível (caso contrário "").
        - "classificacao": classificação visível na coluna CLASSIFICAÇÃO se existir ("Superado", "Atingido", "Próximo", "Não Atingido", ou "" caso contrário).

        Ignore cabeçalhos da tabela ou linhas de rodapé/totais gerais ("TOTAL", "Pontuação Total", etc.).
        Devolva estritamente no formato JSON pedido, preservando a ordem das linhas na imagem.
      `;

      const response = await generateContentWithFallbackAndRetry(ai, {
        model: 'gemini-3.5-flash',
        contents: [
          {
            inlineData: {
              mimeType: mimeType || 'image/png',
              data: fileBase64,
            },
          },
          prompt,
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rows: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tema: { type: Type.STRING },
                    objetivoStr: { type: Type.STRING },
                    pontosPossiveisStr: { type: Type.STRING },
                    resultadoStr: { type: Type.STRING },
                    classificacao: { type: Type.STRING },
                  },
                  required: ["tema", "objetivoStr", "pontosPossiveisStr"],
                },
              },
            },
            required: ["rows"],
          },
        },
      });

      const textOutput = response.text;
      if (!textOutput) {
        throw new Error("No text output was returned by the Gemini API.");
      }

      const parsed = JSON.parse(textOutput.trim());
      const rows = (Array.isArray(parsed.rows) ? parsed.rows : [])
        .filter((r: any) => r?.tema && !/^total$/i.test(String(r.tema).trim()))
        .map((r: any) => ({
          tema: String(r.tema || "").trim(),
          objetivo: parseOptionalNumber(r.objetivoStr),
          pontosPossiveis: parseOptionalNumber(r.pontosPossiveisStr) ?? 0,
          resultado: parseOptionalNumber(r.resultadoStr),
          classificacao: String(r.classificacao || "").trim(),
        }));

      res.json({ rows });
    } catch (error: any) {
      console.error("[Objectives Image API] Error detailed:", error);
      res.status(500).json({ error: error.message || "Failed to process objectives image" });
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  const httpServer = http.createServer(app);

  // Serve static UI assets or bind Vite dev middleware
  if (process.env.NODE_ENV !== "production") {
    const hmrConfig = process.env.DISABLE_HMR === "true" ? false : { server: httpServer };
    let viteMiddleware: express.RequestHandler | null = null;
    const viteReadyPromise = createViteServer({
      server: { middlewareMode: true, allowedHosts: true, hmr: hmrConfig },
      appType: "spa",
    })
      .then((vite) => {
        viteMiddleware = vite.middlewares;
      })
      .catch((err) => {
        console.error("Failed to initialize Vite dev server:", err);
        process.exit(1);
      });

    app.use(async (req, res, next) => {
      if (!viteMiddleware) {
        await viteReadyPromise;
      }
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      next();
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server starting on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
