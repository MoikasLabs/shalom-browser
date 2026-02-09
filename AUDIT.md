# SOC2 Compliance & Audit Logging

## Security Controls

### Audit Logging
All actions logged with:
- Timestamp (UTC)
- Action type
- User/IP (if configured)
- Success/failure
- Data access patterns

### Secrets Management
- Wallet private key: Never logged, stored only in memory
- API credentials: Environment variables only
- No hardcoded secrets in git

### Data Retention
- Screenshots: Auto-deleted after 24h / 50 file limit
- Logs: Rotated daily, 30-day retention
- Session data: Ephemeral (in-memory only)

### Access Controls
- API binds to localhost only (127.0.0.1)
- No external network exposure
- CORS restricted to known origins (configurable)

## Compliance Checklist

| Control | Status | Implementation |
|---------|--------|----------------|
| CC6.1 Logical access security | ✅ | Localhost-only binding |
| CC6.2 Access removal | ✅ | /close endpoint, auto-cleanup |
| CC6.3 Access modifications | ✅ | No persistent user accounts |
| CC7.1 Detection of security events | ⚠️ | Partial - add alert hooks |
| CC7.2 Incident recovery | ✅ | Stateless design, easy restart |
| CC8.1 Data integrity | ✅ | Read-only browsing by default |

## Future Hardening
- [ ] Add API key authentication option
- [ ] Add request rate limiting
- [ ] Add webhook alerts for suspicious activity
- [ ] Add detailed audit logging to file/syslog
- [ ] Add mTLS for internal service communication
