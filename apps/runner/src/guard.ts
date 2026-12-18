/**
 * Where a cloud check may connect. A monitor is configured by a user but runs inside the
 * operator's network, so only public addresses are reachable.
 */
import { EngineError, type NetworkGuard } from '@flitzer/engine'
import dns from 'node:dns'
import net from 'node:net'

export const DEFAULT_BLOCKED_PORTS = [
  22, 23, 25, 465, 587, 2375, 2376, 3306, 5432, 6379, 11211, 27017,
]

export interface GuardOptions {
  /** When not empty, the only host names that may be contacted. Used when secrets are sent. */
  allowedHosts?: string[]
  /** Private ranges the operator deliberately opens, such as 10.1.0.0/16. */
  allowRanges?: string[]
  blockedPorts?: number[]
}

function list(ranges: [string, number][], type: 'ipv4' | 'ipv6') {
  const blocked = new net.BlockList()
  for (const [address, prefix] of ranges) blocked.addSubnet(address, prefix, type)
  return blocked
}

const PRIVATE_V4 = list(
  [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
    // The Azure platform address, public in form.
    ['168.63.129.16', 32],
  ],
  'ipv4',
)

/** Cloud metadata services. No setting opens these. */
const METADATA = list(
  [
    ['169.254.0.0', 16],
    ['100.100.100.200', 32],
    ['168.63.129.16', 32],
  ],
  'ipv4',
)
METADATA.addSubnet('fd00:ec2::', 32, 'ipv6')

// Only ordinary global unicast IPv6 is public. Everything outside 2000::/3 is refused, which
// covers loopback, link-local, unique-local, IPv4-mapped and NAT64 forms.
const GLOBAL_V6 = list([['2000::', 3]], 'ipv6')
const SPECIAL_V6 = list(
  [
    ['2001::', 23],
    ['2001:db8::', 32],
    ['2002::', 16],
    ['3fff::', 20],
  ],
  'ipv6',
)

function parseRanges(ranges: string[]) {
  const allowed = new net.BlockList()
  for (const range of ranges) {
    const [address = '', prefix] = range.split('/')
    const family = net.isIP(address)
    if (!family) throw new Error(`Not an address range: ${range}`)
    const type = family === 4 ? 'ipv4' : 'ipv6'
    allowed.addSubnet(address, Number(prefix ?? (family === 4 ? 32 : 128)), type)
  }
  return allowed
}

const refused = (message: string) => new EngineError('INVALID_REQUEST', `Blocked: ${message}`)

const host = (name: string) =>
  name
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()

export function createGuard(options: GuardOptions = {}): NetworkGuard {
  const opened = parseRanges(options.allowRanges ?? [])
  const ports = new Set(options.blockedPorts ?? DEFAULT_BLOCKED_PORTS)
  const hosts = new Set((options.allowedHosts ?? []).map(host))

  const permitted = (address: string) => {
    const family = net.isIP(address)
    if (!family) return false
    const type = family === 4 ? 'ipv4' : 'ipv6'
    if (METADATA.check(address, type)) return false
    if (opened.check(address, type)) return true
    return family === 4
      ? !PRIVATE_V4.check(address, type)
      : GLOBAL_V6.check(address, type) && !SPECIAL_V6.check(address, type)
  }

  return {
    check(url) {
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw refused('only http and https can be checked')
      }
      const name = host(url.hostname)
      if (hosts.size && !hosts.has(name)) {
        throw refused(`${name} is not one of the hosts this monitor may send its secrets to`)
      }
      const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
      if (ports.has(port)) throw refused(`port ${port} is not open to monitors`)
      // An address written in the URL is never looked up, so it is checked here.
      if (net.isIP(name) && !permitted(name)) throw refused(`${name} is not a public address`)
    },
    lookup(hostname, lookupOptions, callback) {
      dns.lookup(hostname, { ...lookupOptions, all: true }, (error, addresses) => {
        if (error) return callback(error, '')
        // One forbidden answer refuses the name: nothing is left to chance or to a second lookup.
        if (!addresses.length || !addresses.every((a) => permitted(a.address))) {
          return callback(refused(`${hostname} does not lead to a public address`), '')
        }
        if (lookupOptions.all) return callback(null, addresses)
        callback(null, addresses[0]!.address, addresses[0]!.family)
      })
    },
  }
}
