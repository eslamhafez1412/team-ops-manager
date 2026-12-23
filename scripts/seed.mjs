import { readFile } from "node:fs/promises";
import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { PrismaClient } from "@prisma/client";

const scrypt = promisify(scryptCallback);
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, 64, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), key.toString("base64")].join("$");
}

const prisma = new PrismaClient();

const departments = JSON.parse(
  await readFile(new URL("../config/departments.json", import.meta.url), "utf8")
);
const agents = JSON.parse(await readFile(new URL("../config/agents.json", import.meta.url), "utf8"));

for (const department of departments.departments) {
  await prisma.department.upsert({
    where: { id: department.id },
    update: {
      nameAr: department.name_ar,
      description: (department.responsibilities ?? []).join(" · ") || null
    },
    create: {
      id: department.id,
      nameAr: department.name_ar,
      description: (department.responsibilities ?? []).join(" · ") || null
    }
  });
}

for (const agent of agents.agents) {
  await prisma.agent.upsert({
    where: { id: agent.id },
    update: {
      name: agent.name,
      provider: agent.provider,
      role: agent.role,
      departmentId: agent.department,
      capabilities: agent.capabilities ?? []
    },
    create: {
      id: agent.id,
      name: agent.name,
      provider: agent.provider,
      role: agent.role,
      departmentId: agent.department,
      status: "PLANNED",
      capabilities: agent.capabilities ?? []
    }
  });
}

const ownerEmail = process.env.OWNER_EMAIL;
const ownerPassword = process.env.OWNER_PASSWORD;
const ownerName = process.env.OWNER_DISPLAY_NAME ?? "Project Owner";

if (ownerEmail && ownerPassword) {
  const email = ownerEmail.trim().toLowerCase();
  const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
  // A restart must never undo a password changed inside the app; reset only on request.
  const reset = process.env.OWNER_PASSWORD_RESET === "true";
  if (existing && !reset) {
    console.log("owner exists, left unchanged:", email);
  } else if (existing) {
    const passwordHash = await hashPassword(ownerPassword);
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        displayName: ownerName,
        role: "OWNER",
        active: true,
        passwordHash,
        failedLoginCount: 0,
        lockedUntil: null,
        tokenVersion: { increment: 1 }
      }
    });
    await prisma.refreshToken.updateMany({
      where: { userId: existing.id, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    console.log("owner updated:", email);
  } else {
    const passwordHash = await hashPassword(ownerPassword);
    const created = await prisma.user.create({
      data: {
        displayName: ownerName,
        email,
        authSubject: `local:${randomBytes(12).toString("hex")}`,
        role: "OWNER",
        active: true,
        passwordHash
      }
    });
    console.log("owner created:", email, created.id);
  }
} else {
  console.log("no owner credentials in env; skipped owner provisioning");
}

console.log(
  "departments:",
  await prisma.department.count(),
  "agents:",
  await prisma.agent.count(),
  "users:",
  await prisma.user.count()
);
await prisma.$disconnect();
