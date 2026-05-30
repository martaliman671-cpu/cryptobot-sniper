-- Query 1: rppmr1 order
SELECT 
  co.id, 
  co.amount, 
  co.status, 
  co.claimed_at, 
  u.name as operator_name, 
  u.email as operator_email,
  co.created_at, 
  co.qr_status, 
  co.remote_confirm_status, 
  co.remote_confirm_error,
  io.external_order_id,
  sc.title as source_title
FROM "CaughtOrder" co
LEFT JOIN "User" u ON co."operatorId" = u.id
LEFT JOIN "IncomingOrder" io ON co."incomingOrderId" = io.id
LEFT JOIN "SourceConnection" sc ON co."sourceConnectionId" = sc.id
WHERE co.id LIKE '%rppmr1'
ORDER BY co.created_at DESC
LIMIT 5;

-- Query 2: recent orders around 13:17
SELECT 
  co.id, 
  co.amount, 
  co.status, 
  u.name as operator_name, 
  co.created_at,
  io.external_order_id
FROM "CaughtOrder" co
LEFT JOIN "User" u ON co."operatorId" = u.id
LEFT JOIN "IncomingOrder" io ON co."incomingOrderId" = io.id
WHERE co.created_at BETWEEN '2026-04-03 13:15:00' AND '2026-04-03 13:20:00'
ORDER BY co.created_at DESC
LIMIT 10;

-- Query 3: all orders April 3
SELECT 
  co.id, 
  co.amount, 
  co.status, 
  u.name as operator_name, 
  co.created_at,
  io.external_order_id
FROM "CaughtOrder" co
LEFT JOIN "User" u ON co."operatorId" = u.id
LEFT JOIN "IncomingOrder" io ON co."incomingOrderId" = io.id
WHERE co.created_at >= '2026-04-03' AND co.created_at < '2026-04-04'
ORDER BY co.created_at DESC
LIMIT 20;

-- Query 4: processing attempts for rppmr1
SELECT 
  pa.attempt_type, 
  pa.result, 
  pa.error_code, 
  pa.error_message, 
  pa.created_at
FROM "ProcessingAttempt" pa
JOIN "CaughtOrder" co ON pa."caughtOrderId" = co.id
WHERE co.id LIKE '%rppmr1'
ORDER BY pa.created_at DESC
LIMIT 10;
