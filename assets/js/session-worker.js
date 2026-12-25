const accounts = [];

self.addEventListener("connect", ({ ports: [port] }) => {
  port.onmessage = ({ data: { id, account } }) => {
    accounts.push(account);
    port.postMessage({ id });
  };
  port.postMessage({ accounts });
});
