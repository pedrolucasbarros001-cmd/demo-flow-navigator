# Caixote

Estúdio de música para celular, com código, nome, visual e sons próprios. Fica isolado nesta pasta e não usa nada do restante do repositório.

- `www/motor.js`: motor de áudio (sequenciador, mixer, automação). Roda ao vivo e na exportação.
- `www/caixas.js`: instrumentos e efeitos de fábrica. Usam a mesma API dos plugins.
- `www/js/`: interface, gravação, arquivos e instalação de plugins.
- `www/js/afina.js`: tela do Afina (autotune) e modo gráfico, nota por nota. O som está em `Altura` e `Graos`, em `caixas.js`.
- `www/catalogo/`: plugins de exemplo, no formato instalável.
- `ios/`: aplicativo de iPhone em Swift. Carrega tudo do próprio pacote, sem internet.

## Testes

```bash
node --test testes/*.test.mjs      # motor, formatos e manifestos
node testes/navegador.cjs [pasta]  # percorre o app com toque; salva fotos se receber uma pasta
```

## App de iPhone

O fluxo `.github/workflows/caixote-ios.yml` compila num Mac, abre o app no simulador, confere som, plugin e exportação e gera `Caixote.ipa` **sem assinatura**. O iOS só instala depois de assinado com uma conta Apple.

Num Mac: `brew install xcodegen && cd ios && xcodegen generate`, abra o projeto, escolha sua equipe em Signing e rode no aparelho.

## Plugins

Um plugin é um arquivo `.js` que começa com um manifesto em JSON e define a classe `Plugin`. O texto `GUIA`, em `www/js/plugins.js`, descreve o formato completo e é o que o botão "Copiar pedido para o Claude" copia. Uma cadeia é um `.json` com a lista de caixas e seus ajustes, instalada pelo mesmo caminho.

Antes de instalar, o plugin roda num Worker sem rede nem banco, com os botões nos valores iniciais, mínimos e máximos. Se falhar depois, tocando, o motor desliga só aquela caixa. Um laço infinito que só apareça durante a música ainda pode travar o áudio até reabrir o app.

## Limites conhecidos

- Não carrega plugins VST nem AUv3.
- Não exporta MP3; exporta WAV, MIDI e projeto.
- Compasso fixo em 4/4.
