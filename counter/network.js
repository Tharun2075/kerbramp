// One home or phone gets a whole IPv6 /64, so its first four groups are the visitor. IPv4 stays whole.
export function network(ip) {
  const text = String(ip).toLowerCase().split("%")[0];
  const mapped = text.match(/^(?:0*:)*:?(?:0*:)*ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!text.includes(":")) return text;
  const [head, tail] = text.split("::");
  const groups = head ? head.split(":") : [];
  const rest = tail ? tail.split(":") : [];
  while (tail !== undefined && groups.length + rest.length < 8) groups.push("0");
  return [...groups, ...rest].slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
