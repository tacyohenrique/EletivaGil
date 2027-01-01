import express, { type Express, type Request } from "express";
import fs from "fs";
import { type Server } from "http";
import { nanoid } from "nanoid";
import path from "path";

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  // Vite só existe em desenvolvimento; a imagem de produção não o instala
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    configFile: path.resolve(import.meta.dirname, "../..", "vite.config.ts"),
    server: serverOptions,
    appType: "custom",
  });

  // Recarrega o modelo só quando o arquivo muda, nunca por requisição.
  const index = path.resolve(import.meta.dirname, "../..", "client", "index.html");
  let html = await fs.promises.readFile(index, "utf-8");
  vite.watcher.add(index);
  vite.watcher.on("all", (event, file) => {
    if ((event === "change" || event === "add") && path.resolve(file) === index) {
      try {
        html = fs.readFileSync(index, "utf-8");
      } catch (error) {
        console.error("Falha ao atualizar o HTML de desenvolvimento", error);
      }
    }
  });
  app.use(vite.middlewares);
  app.use(async (req, res, next) => {
    const url = req.originalUrl;

    try {
      let template = html;
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`
      );
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

function htmlComPrevia(html: string, req: Request) {
  const host = req.get("host");
  if (!host || !/^[a-z0-9.:-]+$/i.test(host)) return html;
  const protocolo = req.get("x-forwarded-proto")?.split(",")[0].trim() === "https" ? "https" : req.protocol;
  return html.replace('content="/eletiva-gil.png"', `content="${protocolo}://${host}/eletiva-gil.png"`);
}

export function serveStatic(app: Express) {
  const distPath =
    process.env.NODE_ENV === "development"
      ? path.resolve(import.meta.dirname, "../..", "dist", "public")
      : path.resolve(import.meta.dirname, "public");
  if (!fs.existsSync(distPath)) {
    console.error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }

  const html = fs.readFileSync(path.resolve(distPath, "index.html"), "utf-8");
  app.get("/index.html", (req, res) => {
    res.type("html").send(htmlComPrevia(html, req));
  });
  app.use(express.static(distPath, { index: false, redirect: false }));

  // fall through to index.html if the file doesn't exist
  app.use((req, res) => {
    res.type("html").send(htmlComPrevia(html, req));
  });
}
