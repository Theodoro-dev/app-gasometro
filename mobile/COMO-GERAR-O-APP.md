# Gerar o app Gasômetro (Android/iOS)

## 1. Pré-requisito: API com HTTPS fixo
O app exige a variável de ambiente `EXPO_PUBLIC_API_URL` apontando para o seu servidor da API.
Hospede a API (Render, Railway, Fly.io, VPS...) com HTTPS e MySQL gerenciado e defina:
    npx eas-cli@latest env:create --name EXPO_PUBLIC_API_URL --value https://SUA-API.com --environment preview --visibility plaintext
    (repita com --environment production)
Android release bloqueia http:// puro; use https.

## 2. Android (APK para instalar direto — grátis)
    npm install
    npx eas-cli@latest login
    npx eas-cli@latest init
    npx eas-cli@latest build --platform android --profile preview
Ao terminar, abra o link do build no celular e instale o APK.

## 3. iOS
- Só testar: `npx expo start` + app Expo Go no iPhone (grátis).
- Instalável de verdade (TestFlight/App Store): precisa Apple Developer Program (US$ 99/ano):
    npx eas-cli@latest build --platform ios --profile production
    npx eas-cli@latest submit --platform ios

## 4. Play Store
    npx eas-cli@latest build --platform android --profile production   # gera .aab
    npx eas-cli@latest submit --platform android
(1ª publicação exige subir o .aab manualmente no Play Console; conta Google Play: US$ 25 única.)

## Antes de publicar
- As credenciais de demonstração já foram removidas da tela de login (`App.tsx`) e `DEMO_MODE` já vem desligado por padrão no servidor.
- Defina um `JWT_SECRET` forte no `.env` de produção.
