export function portal(node: HTMLElement) {
  document.body.appendChild(node);
  return () => {
    node.remove();
  };
}
