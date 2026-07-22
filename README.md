# Find and Replace — Extensão Chrome

Extensão que encontra e substitui texto em qualquer página da web (texto da página, inputs, textareas e campos contenteditable).

## Como instalar

1. Abra o Chrome e vá em `chrome://extensions`
2. Ative o **Modo do desenvolvedor** (canto superior direito)
3. Clique em **Carregar sem compactação**
4. Selecione a pasta deste projeto (`find-and-replace`)

## Como usar

1. Abra qualquer página http/https
2. Clique no ícone da extensão (ou use `Ctrl+Shift+H` / `Cmd+Shift+H` no Mac)
3. Digite o texto a procurar e o texto de substituição
4. Opcional: marque **Diferenciar maiúsculas** ou **Palavra inteira**
5. Clique em **Contar** para ver quantas ocorrências existem, ou **Substituir tudo** para aplicar

As preferências (textos e opções) são lembradas entre usos.

## Arquivos

- `manifest.json` — configuração Manifest V3
- `popup.html` / `popup.css` / `popup.js` — interface e lógica
- `icons/` — ícones da extensão
