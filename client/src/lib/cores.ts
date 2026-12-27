/** Preto ou branco, o que for mais legível sobre a cor da turma (#rrggbb). */
export function corDaLetra(fundo: string): "#000000" | "#ffffff" {
  const canais = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(fundo);
  if (!canais) return "#ffffff";
  const [r, g, b] = canais.slice(1).map(c => {
    const v = parseInt(c, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  // Acima desta luminância, o preto tem mais contraste que o branco (WCAG)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}
