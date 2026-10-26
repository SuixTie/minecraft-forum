import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import multer from "multer";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { router as authRouter } from "./auth.js";
import { router as forumRouter } from "./forum.js";
import { router as filesRouter } from "./files.js";
import { router as supportRouter } from "./support.js";
import { router as moderationRouter } from "./moderation.js";
import { HttpError, origin, db } from "./core.js";
export const app = express();
app.disable("x-powered-by");
const proxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 5)
  throw new Error("Invalid TRUST_PROXY_HOPS");
if (proxyHops) app.set("trust proxy", proxyHops);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: "128kb" }));
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Слишком много запросов. Подождите минуту" },
  }),
);
app.use("/api", (req, res, next) => {
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.get("origin") !== origin
  ) {
    res.status(403).json({ error: "Недопустимый источник запроса" });
    return;
  }
  next();
});
// Liveness probes must not keep a serverless database awake.
app.get("/api/health", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ status: "ok" });
});
app.get("/api/ready", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    await db.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});
app.use("/api", authRouter, forumRouter, filesRouter, supportRouter, moderationRouter);
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Маршрут не найден" }),
);
const frontend = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../frontend/dist",
);
app.use(express.static(frontend, { index: false }));
app.get("/{*path}", (_req, res, next) =>
  res.sendFile(path.join(frontend, "index.html"), (err) => err && next(err)),
);
app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (res.headersSent) return;
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof ZodError) {
      res
        .status(400)
        .json({
          error: error.issues
            .map((x) => `${x.path.join(".")}: ${x.message}`)
            .join("; "),
        });
      return;
    }
    if (error instanceof multer.MulterError) {
      res
        .status(400)
        .json({
          error: "Не удалось принять файл: максимум 10 МБ, один файл за запрос",
        });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        res
          .status(409)
          .json({
            error: "Ник или email уже используется либо запись уже существует",
          });
        return;
      }
      if (["P2003", "P2025"].includes(error.code)) {
        res.status(400).json({ error: "Связанная запись не найдена" });
        return;
      }
      if (error.code === "P2034") {
        res
          .status(409)
          .json({ error: "Данные изменились. Повторите действие" });
        return;
      }
    }
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: "Некорректный JSON" });
      return;
    }
    console.error(
      "Request failed",
      error instanceof Error ? error.name : "unknown",
    );
    res.status(500).json({ error: "Ошибка сервера. Попробуйте позже" });
  },
);
