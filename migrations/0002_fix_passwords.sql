-- Fix password hashes to correct SHA-256 values
-- admin123 → 240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9
-- viewer123 → 65375049b9e4d7cad6c9ba286fdeb9394b28135a3e84136404cfccfdcc438894

UPDATE users SET password_hash='240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9' 
  WHERE username='admin';

UPDATE users SET password_hash='65375049b9e4d7cad6c9ba286fdeb9394b28135a3e84136404cfccfdcc438894' 
  WHERE username='viewer';
