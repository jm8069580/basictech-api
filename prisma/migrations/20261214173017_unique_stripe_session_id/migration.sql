-- Fase 4 (validacion): un pedido por sesion de Stripe. Stripe puede
-- reenviar el webhook checkout.session.completed; el indice unico mas
-- la verificacion en WebhookService hacen el handler idempotente.
-- En Postgres, un indice unico admite multiples NULL (ordenes manuales).
CREATE UNIQUE INDEX "orders_stripeSessionId_key" ON "orders"("stripeSessionId");
