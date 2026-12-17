-- Motor de reglas de content: cola propia para los eventos de negocio (`emit`). Migración aditiva: las réplicas
-- anteriores no leen esta tabla, así que no pueden tomar un evento como si fuera una fila de auditoría.
CREATE TABLE "event_outbox" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "payload" JSONB NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(3),

    CONSTRAINT "event_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "event_outbox_idempotencyKey_key" ON "event_outbox"("idempotencyKey");

-- CreateIndex
CREATE INDEX "event_outbox_status_nextAttemptAt_idx" ON "event_outbox"("status", "nextAttemptAt");
