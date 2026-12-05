-- 0183 A MINŐSÉGÜGYES KOLLÉGÁK OPERÁTOR-FIÓKJA (koordinátor 2026-12-05: „kézzel élesbe nem írunk … legyen kód … fiók qa1, qa2
-- és qa3”; ADR-XXXX). A három minőségügyes kolléga-session ezzel lép be a konzolra, és a rendes végponton (POST /qa-itelet)
-- rögzíti az ítéletét — élesi DB-be kézzel senki nem ír.
--
-- A jelszó gépi (24 véletlen bájt, base64url), a repóban CSAK a scrypt-hash él (src/auth/tenantAuth.ts hashPassword
-- alak: <só>:<hash>); a jelszó a dev gépen: ~/.config/citoviso/qa1/qa2/qa3-prod-operator.txt (0600).
-- Csere: scripts/operator-user.ts <név> (új jelszót generál, a régi munkameneteket lezárja).
--
-- ⛔ ADDITÍV: meglévő fiókhoz nem nyúl (ha már van ilyen nevű operátor, kihagyja).
INSERT INTO operator_user (username, display_name, role, password_hash)
SELECT 'qa1', 'Minőségügyes kolléga 1', 'qa', '7806e52205e70f4b3123616911a57ce6:e3809a3babf306ce84f0dd5d8e3e5821719985ea2dc598305aabe90026ffd96c'
 WHERE NOT EXISTS (SELECT 1 FROM operator_user WHERE lower(username) = 'qa1');
INSERT INTO operator_user (username, display_name, role, password_hash)
SELECT 'qa2', 'Minőségügyes kolléga 2', 'qa', '9b792c380937cfe2c84a83afb3f976cf:a2e5e0d0b2d9e9ac232ab812e1686e7ed257950c2c58ff7fa7618b84cf51c56b'
 WHERE NOT EXISTS (SELECT 1 FROM operator_user WHERE lower(username) = 'qa2');
INSERT INTO operator_user (username, display_name, role, password_hash)
SELECT 'qa3', 'Minőségügyes kolléga 3', 'qa', '30c45df74d6e25a077714f8ca300cd56:2682f03dd7f2063d3858264fda0042958c470504670f6ff86d43bec97f315520'
 WHERE NOT EXISTS (SELECT 1 FROM operator_user WHERE lower(username) = 'qa3');
