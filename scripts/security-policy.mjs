export const requiredVersions = {
  next: "16.4.5",
  react: "19.2.9",
  "react-dom": "19.2.9",
  "react-server-dom-webpack": "19.2.9",
  "eslint-config-next": "16.4.5",
  vinext: "1.2.0",
  "@vitejs/plugin-rsc": "0.5.37",
};

export function atLeast(actual, minimum) {
  if (!/^\d+\.\d+\.\d+$/.test(actual ?? "")) return false;
  const a = actual.split(".").map(Number), b = minimum.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}
