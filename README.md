# Caderneta de saúde

Aplicativo pessoal (PWA) para acompanhar pressão arterial, peso e medidas, glicose, hábitos, exames de laboratório, bioimpedância e remédios com horários.

**Abrir:** https://capi-linux.github.io/caderneta-saude/

- Funciona no celular (Android) e no computador; instale pelo Chrome em "Instalar app" ou "Adicionar à tela inicial".
- Funciona sem internet depois da primeira abertura.
- **Os dados ficam só no aparelho** (IndexedDB), com criptografia AES-256 opcional por senha. Este repositório contém apenas o código do aplicativo.
- Cópia de segurança em .zip (registros + fotos + PDFs), compartilhável pelo Google Drive, WhatsApp ou e-mail; a importação mescla sem duplicar.
- Leitura de laudos em PDF no próprio aparelho; leitura de fotos (aparelho de pressão, balança, receitas, bioimpedância) com a API da Anthropic, usando a chave do próprio usuário.

Ferramenta de acompanhamento: não substitui consulta médica.

Bibliotecas incluídas: [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) e [JSZip](https://github.com/Stuk/jszip) (MIT).
