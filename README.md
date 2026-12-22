# GoodLuckCoin Proof of Fortune V2 — Mainnet terminal

Independent, self-hosted PoF V2 terminal on TON Mainnet. The terminal does not deploy another Vault, does not receive protocol or bot secrets, and attributes participation to its registered terminal owner. Source release with 58 tests passed in the full staging distribution, including Telegram integration; this independent terminal distribution passed 50/50 applicable contract and terminal tests, with RU/EN SSR and production build. The independent terminal does not include the centrally hosted Telegram bot or its administration/referral service.

## Public on-chain contracts

- Vault: `0:1dc7f8db075a130c0a847f9560a03f193efe9c520381495e79aa1039754169ed`
- GLCIP: `0:bb9644dab328c3ef0f1e103a58d921f2f58eead2a4edcfd6c5c6726f31dc76ae`
- GLC Jetton Master: `0:712694d1724fb21318bd38d903deaa7074471767104128b5a15c43bd32554756`

## Что понадобится

- Отдельный VPS с Ubuntu, доступом root, публичным IP и доступными портами 80/443.
- Node.js 24, Git, Nginx и действующий HTTPS-сертификат (свой домен или имя на sslip.io).
- Публичный адрес собственного TON Mainnet-кошелька (EQ/UQ), немного TON для регистрации терминала. Seed-фраза не нужна для установки самого терминала.
- Собственный Mainnet RPC API-ключ TON Center. Вводится скрыто при установке, не публикуется в GitHub.

## Установка на чистый VPS (команды по порядку)

Замените `IP_VPS`, `YOUR_DOMAIN` и `EQ_OR_UQ_WALLET` своими значениями. Все команды после SSH выполняются на VPS как root. Если SSH нестабилен, используйте tmux.

```bash
ssh root@IP_VPS
apt-get update
apt-get install -y git curl nginx certbot python3-certbot-nginx python3 iproute2 ca-certificates tmux
```

Создайте домен с A-записью на IP VPS. Бесплатный вариант: для IP 203.0.113.10 имя `203-0-113-10.sslip.io` (пример, замените своим IP). У провайдера должны быть открыты 80/443; если используется UFW, разрешите их, не блокируя SSH.

```bash
DOMAIN=YOUR_DOMAIN
printf 'server { listen 80; server_name %s; location / { return 200 "ok"; } }\n' "$DOMAIN" > /etc/nginx/sites-available/glc
ln -sfn /etc/nginx/sites-available/glc /etc/nginx/sites-enabled/glc
nginx -t && systemctl enable --now nginx && systemctl reload nginx
certbot --nginx -d "$DOMAIN"
curl -fsS "https://$DOMAIN/"
```

Команды конфигурирования Nginx предназначены для чистого VPS. На сервере с действующими сайтами используйте отдельный HTTPS virtual host, не перезаписывайте их.

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs
node -v && npm -v
ss -ltn | grep ':3208 ' || true
tmux new-session -As glc-setup
```

После подключения к tmux установите из репозитория (URL этого репозитория):

```bash
git clone https://github.com/GoodLuckCoin-PoF/GoodLuckCoin-proof-of-fortune-mainnetV2.git
cd GoodLuckCoin-proof-of-fortune-mainnetV2
sudo bash deploy.sh --vps YOUR_DOMAIN EQ_OR_UQ_WALLET
```

На запрос политики введите `APPROVE`, затем свой Mainnet RPC key в скрытое поле. Установка проверит хеши, канонические контракты, соберёт приложение, выполнит локальные тесты и настроит независимый сервис. Если SSH оборвётся, с локального компьютера снова подключитесь: `ssh -t root@IP_VPS 'tmux attach -t glc-setup'`.

Откройте `https://YOUR_DOMAIN/v2-mainnet-complete/`, подключите тот же кошелёк владельца, выберите «Ещё» → «Активировать терминал VPS» и подтвердите регистрацию в кошельке. **Не разворачивайте Vault или GLCIP повторно.**

```bash
systemctl is-active glc-v2-mainnet-complete-candidate.service
curl -fsS https://YOUR_DOMAIN/v2-mainnet-complete/api/bot-status
```

Ожидается `active`, правильные Mainnet адреса и `ready:true` после регистрации терминала и готовности канонического Vault. Терминал позволяет пользователям участвовать в PoF и получать подписанные билеты допуска. Опциональный сервис автоматизации использует отдельный активный V4R2-кошелёк, который оператор пополняет сам; для запуска `install-mainnet-automation.sh --apply` после проверки состояния и утверждения лимита расходов. Никому не передавайте mnemonic. Обычная установка терминала не требует ключа администратора или бота. Контрольные транзакции и проверка безопасности должны предшествовать публичному запуску; остатки TON и GLC не гарантируются при неизвестных сетевых сбоях.
