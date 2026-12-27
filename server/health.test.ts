import { afterEach, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";

const saude = () => appRouter.createCaller({ user: null, req: {}, res: {} } as TrpcContext).system.health({ timestamp: 0 });

afterEach(() => vi.unstubAllEnvs());

it("a checagem de saúde falha sem o banco", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("DATABASE_URL", "");
  await expect(saude()).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
});
