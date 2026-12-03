#!/bin/zsh
# 双击启动 MeowTabby Chrome 开发模式（带本地 YOLO 模型 + 正式计费后端）
# 使用固定用户数据目录，每次打开都继承上一次的登录态与配置
# 可将本文件复制/移动到桌面、访达侧栏或任意位置双击运行

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/Library/pnpm:$HOME/.local/share/pnpm:$PATH"
if ! command -v pnpm >/dev/null 2>&1; then
  [ -f "$HOME/.zprofile" ] && source "$HOME/.zprofile" >/dev/null 2>&1
  [ -f "$HOME/.zshrc" ] && source "$HOME/.zshrc" >/dev/null 2>&1
fi

cd /Users/Luo_F/vs_code/MeowTabby || {
  echo "❌ 找不到项目目录: /Users/Luo_F/vs_code/MeowTabby"
  read -k 1 "?按任意键关闭窗口..."
  exit 1
}

echo "🚀 正在启动 MeowTabby Chrome 开发模式（带本地模型）..."
echo "   目录: $(pwd)"
echo "   后端: https://mtapi.netxmeow.top"
echo "   图标: 蓝色开发猫（翻译开启时显示彩色猫）"
echo "   浏览器数据目录: $HOME/.meowtabby-edge-dev-profile"
echo "   停止服务请按 Ctrl + C"
echo ""

# 固定 profile 目录需预先存在：web-ext 开启保留改动时不会自动创建它
mkdir -p "$HOME/.meowtabby-edge-dev-profile" || {
  echo "❌ 无法创建浏览器数据目录: $HOME/.meowtabby-edge-dev-profile"
  read -k 1 "?按任意键关闭窗口..."
  exit 1
}

WXT_SKIP_ENV_VALIDATION=true \
WXT_BILLING_API_URL=https://mtapi.netxmeow.top \
WXT_DEV_ICON=true \
WXT_BUNDLE_MODEL=true \
pnpm dev

exit_code=$?
if [ $exit_code -ne 0 ] && [ $exit_code -ne 130 ]; then
  echo ""
  echo "⚠️ 进程异常退出（退出码: $exit_code）"
  read -k 1 "?按任意键关闭窗口..."
fi
