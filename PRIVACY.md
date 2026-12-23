# 翻译喵（MeowTabby）隐私政策

**生效日期：2026 年 12 月 21 日**

翻译喵（MeowTabby，下称“本扩展”）是一款基于 GPL-3.0 开源的浏览器翻译扩展（[源代码](https://github.com/Cola-LUO/meowtabby)）。我们深知个人信息对你的重要性，并会按照本政策处理你的数据。使用本扩展即表示你已理解并同意本政策的内容。

## 1. 我们收集哪些数据

### 1.1 账户信息（仅当使用内置翻译服务时）

使用内置的按量计费翻译服务时，你需要注册账户，我们会收集：

- **邮箱地址**：作为登录名，并用于发送验证码与密码重置邮件；
- **密码**：仅以哈希形式存储，我们无法看到你的明文密码；
- **可选昵称**：注册时可自行填写。

### 1.2 翻译内容

翻译内容（网页选中文本、输入框文本、PDF 页面中提取的文本）按你选择的翻译通道发送：

- **内置服务通道**：内容经由我们的服务器（`mtapi.netxmeow.top`）转发至 DeepSeek 等 AI 服务商完成翻译；
- **自配服务商通道**：内容由你的浏览器**直接**发送至你自己配置的 AI 服务商（如 DeepSeek、OpenRouter 或 OpenAI 兼容接口），**不经过我们的服务器**。

PDF 翻译的原文件完全在你的浏览器本地解析与渲染，**原 PDF 文件不会被上传**；参与翻译的仅是从页面提取的文本。

### 1.3 使用与计费记录（仅内置服务通道）

为计费与防滥用，我们的服务器会记录：请求时间、所用模型、token 用量、余额变动等账目信息。

### 1.4 登录会话与 IP

- 登录成功后生成的 `session_id` 保存在你浏览器的本地存储（`chrome.storage.local`）中，服务端仅存其哈希值，有效期 7 天；
- 你的 IP 地址用于登录失败锁定等安全防护与限流，不做用户画像。

### 1.5 使用统计

#### 1.5.1 功能使用与性能统计（默认开启）

在 Chrome 和 Edge 浏览器中，本项统计默认开启且不弹同意弹窗（在 Firefox 浏览器中默认关闭）。本项统计适用于全部发行渠道与任意翻译服务商，无需登录账号。

触发相关功能时，扩展会向我们的服务器发送以下字段：

- **随机本地安装标识**：由扩展在本地随机生成，服务端仅存储其哈希值，不与你的账号关联；
- **扩展版本**；
- **功能名称**：网页翻译、划词翻译、自定义 AI 指令、输入翻译、翻译中心、PDF 翻译、视频字幕、朗读（文本转语音）、笔记建议；
- **触发入口**：如弹窗、悬浮按钮、右键菜单、页面自动翻译、快捷键、触控手势、划词工具栏等；
- **执行结果**（成功或失败）与**耗时**；
- **目标语言设置**；
- **服务商类型与类别**（LLM 或非 LLM，不包含具体模型名称或 API 凭据）；
- **自定义 AI 指令的指令 ID 与名称**（仅在使用自定义 AI 指令时）。

统计记录**不会**包含原文、译文、网页 URL/域名/标题、自定义提示词、具体模型名称、API 密钥或凭据、账号信息或原始 IP 地址。和其他网络请求一样，服务器接收请求时会看到连接 IP，但不会在统计记录中保存原始 IP。

你可随时在「通用设置 → 使用体验」关闭「帮助改进用户体验」。关闭后扩展会停止发送此类事件，不影响翻译及其他功能的正常使用。

#### 1.5.2 商店版安装与基础使用统计（需主动同意）

仅在 Chrome 和 Edge 商店发行版中，扩展会在你主动同意后，向翻译喵服务器发送安装、卸载和基础翻译使用事件。我们记录事件类型、接收时间及一个独立随机安装标识的哈希值。使用任何翻译服务商都适用，无需登录。统计记录不保存原文、译文、网页地址、账号或原始 IP。和其他网络请求一样，服务器接收请求时会看到连接 IP，但不会在统计记录中保存原始 IP。

你可在「通用设置 → 使用体验」关闭「发送使用统计」。关闭后扩展会停止发送新事件并移除卸载回传地址，翻译仍可正常使用。

### 1.6 可选功能

- **版面识别模型下载**：PDF 翻译首次使用时会从 huggingface.co（或其镜像 hf-mirror.com）下载约 75MB 的开源模型文件，下载源可看到你的 IP；模型缓存在本地，之后不再重复下载。

## 2. 我们如何使用数据

- 提供翻译服务与计费扣费；
- 发送账户相关的邮件（验证码、密码重置）；
- 保障服务安全（限流、登录保护）；
- 汇总默认开启的功能使用与性能统计，用于排查故障、提升稳定性、优化响应延迟与产品体验；
- 在你主动同意后，汇总商店版的安装、卸载与基础翻译使用统计，以了解整体使用情况并改进翻译喵；
- 处理你提出的问题与数据请求。

我们**不会**出售你的个人信息，**不会**将你的翻译内容用于训练 AI 模型，**不会**将你的数据用于广告投放。

## 3. 数据共享的第三方

| 第三方                            | 何时涉及           | 共享内容                             |
| --------------------------------- | ------------------ | ------------------------------------ |
| DeepSeek 等 AI 服务商             | 使用内置服务翻译时 | 待翻译文本                           |
| 邮件发送服务（阿里云 DirectMail） | 注册/找回密码      | 你的邮箱地址、验证邮件               |
| 你自行配置的 AI 服务商            | 使用自配通道时     | 待翻译文本（浏览器直连，与我们无关） |
| huggingface.co / hf-mirror.com    | 首次下载识别模型   | 下载请求（含 IP）                    |

除上述情形及法律强制要求外，我们不会向任何第三方提供你的数据。

## 4. 数据存储与安全

- 服务端数据（账户、账目）存储于我们的服务器，传输全程使用 HTTPS 加密；
- 密码与 `session_id` 均只存哈希值，库里无明文；
- 扩展配置数据存于你自己的浏览器配置目录中；
- 上述两类使用统计（功能使用与性能统计、商店版安装与基础使用统计）均经 HTTPS 发送至翻译喵服务器（`mtapi.netxmeow.top`），安装标识仅以哈希形式存储，后台按天汇总统计。

## 5. 数据保留与删除

反馈与工单使用注册邮箱识别提交者；我们保存工单正文、回复和邮箱，用于在页面内处理与回复，不发送工单邮件。提交时 Cloudflare Turnstile 会处理验证请求。官网将登录会话保存在浏览器本地；安装扩展后与扩展共享会话。

- 账户与计费账目在账户存续期间保留；
- 登录会话 7 天后自动过期；
- 两类使用统计（功能使用与性能统计、商店版安装与基础使用统计）的明细记录均将在满 90 天后的下一次每日清理中删除；
- 工单附件上传满 14 天自动删除，工单正文和回复继续保留；
- 你可以随时要求删除账户及相关数据：通过第 7 节的联系方式向我们提出，我们将在合理期限内处理并回复。

## 6. 未成年人保护

本扩展面向一般用户，不面向 14 周岁以下儿童，我们不会有意收集儿童的个人信息。

## 7. 联系我们

对本政策或数据处理有任何问题、建议或删除请求，请联系：

**邮箱：luofchn@outlook.com**

我们将在收到后尽快回复（通常不超过 7 个工作日）。

## 8. 政策更新

我们可能适时修订本政策，修订后的版本会在本页面发布并更新生效日期。重大变更会通过适当方式提示你。

---

# MeowTabby Privacy Policy (English)

**Effective date: December 21, 2026**

MeowTabby ("the extension") is an open-source (GPL-3.0) browser translation extension. This policy explains what data we collect and how we handle it. By using the extension, you agree to this policy.

## 1. Data We Collect

### 1.1 Account Information (built-in translation service only)

- **Email address**: used as your login name and for verification / password-reset emails;
- **Password**: stored only as a hash; we never see or store your plaintext password;
- **Optional display name**.

### 1.2 Translation Content

Depending on the translation channel you choose:

- **Built-in service**: content is relayed through our server (`mtapi.netxmeow.top`) to AI providers such as DeepSeek;
- **Your own provider**: content is sent **directly from your browser** to the provider you configured (DeepSeek, OpenRouter, or any OpenAI-compatible endpoint) and **never touches our servers**.

PDF files are parsed and rendered **entirely locally** in your browser; the original PDF is never uploaded. Only extracted text is sent for translation.

### 1.3 Usage & Billing Records (built-in service only)

Timestamps, model used, token usage, and balance changes, for billing and abuse prevention.

### 1.4 Session & IP

- The `session_id` is stored in your browser's local storage; our server stores only its hash. Sessions expire after 7 days.
- Your IP address is used for rate limiting and login protection only.

### 1.5 Usage Statistics

#### 1.5.1 Feature Usage and Performance Statistics (Enabled by Default)

In Chrome and Edge, these statistics are enabled by default without a consent popup (disabled by default in Firefox). They apply across all distribution channels and with any translation provider, without signing in.

When a tracked feature is used, the extension sends the following fields to our server:

- **Random local installation ID**: generated randomly on your device and stored only as a hash on our server; not linked to your account;
- **Extension version**;
- **Feature name**: page translation, selection translation, custom AI action, input translation, translation hub, PDF translation, video subtitles, text-to-speech, or note suggestion;
- **Trigger surface**: such as popup, floating button, context menu, page auto-translation, shortcut, touch gesture, or selection toolbar;
- **Outcome** (success or failure) and **latency**;
- **Target language setting**;
- **Provider type and category** (LLM or non-LLM, without specific model names or API credentials);
- **Custom action ID and name** (only when running a custom AI action).

These statistics **exclude** original text, translations, page URLs/domains/titles, custom prompts, specific model names, API keys/credentials, account information, and raw IP addresses. As with other network requests, the server sees the connection IP when receiving a request, but does not store raw IP addresses in statistics records.

You can turn off **Help improve user experience** at any time under **General settings → User experience**. Turning it off stops sending these events without affecting translation or other features.

#### 1.5.2 Store Release Install and Basic Usage Statistics (Opt-In)

In the Chrome and Edge store releases only, if you actively consent, MeowTabby sends install, uninstall, and basic translation usage events to our server. We store the event type, the time received, and a hash of an independent random installation ID. This works with any translation provider without signing in. Statistics records exclude original text, translations, page URLs, accounts, and raw IP addresses. As with other network requests, the server sees the connection IP when receiving a request, but does not store raw IP addresses in statistics records.

You can turn off **Share usage statistics** under **General settings → User experience**. Turning it off stops new events and removes the uninstall reporting URL. Translation remains available.

### 1.6 Optional Features

- **Layout model download**: on first use of PDF translation, a ~75MB open-source model is downloaded from huggingface.co (or mirror hf-mirror.com), then cached locally.

## 2. How We Use Data

To provide translation and billing services, send account-related emails, keep the service secure, and handle your requests. We use the default-enabled feature usage and performance statistics to troubleshoot issues and improve stability, latency, and product experience. Separately, when you opt in to store release usage statistics, we aggregate install, uninstall, and basic translation usage events to understand overall adoption and improve MeowTabby. We do **not** sell your personal information, do **not** use your translation content to train AI models, and do **not** use your data for advertising.

## 3. Third Parties

| Third party                         | When                             | Data shared                                  |
| ----------------------------------- | -------------------------------- | -------------------------------------------- |
| AI providers (e.g. DeepSeek)        | Translation via built-in service | Text to translate                            |
| Email delivery (Alibaba DirectMail) | Registration / password reset    | Your email address                           |
| Providers you configure             | Own-provider channel             | Text to translate (direct from your browser) |
| huggingface.co / hf-mirror.com      | First model download             | Download request (incl. IP)                  |

We do not disclose your data to any other parties except where required by law.

## 4. Storage & Security

Server data is transmitted over HTTPS; passwords and session IDs are stored only as hashes; extension configuration is stored in your browser profile.

Both categories of usage statistics (feature usage and performance statistics, and opt-in store release install and basic usage statistics) are sent to MeowTabby's server (`mtapi.netxmeow.top`) over HTTPS, with installation IDs stored only as hashes and reported as daily totals.

## 5. Retention & Deletion

Feedback and support tickets use your registered email to identify you. We store the ticket, replies and email to respond on the website; no ticket emails are sent. Cloudflare Turnstile processes verification requests at submission. The website stores the login session locally in your browser and shares it with the extension when installed.

Accounts and billing records are kept while the account exists; sessions expire after 7 days. Detailed records for both categories of usage statistics (feature usage and performance statistics, and opt-in store release install and basic usage statistics) are deleted at the next daily cleanup after they reach 90 days. Ticket attachments are deleted 14 days after upload, while ticket text and replies remain. You may request deletion of your account and data at any time via the contact below.

## 6. Children

The extension is not directed to children under 14, and we do not knowingly collect their personal information.

## 7. Contact

**Email: luofchn@outlook.com**

We typically respond within 7 business days.

## 8. Changes

We may update this policy; the current version is always published on this page with its effective date.
