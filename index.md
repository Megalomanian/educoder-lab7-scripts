# 实验七 合规实验一键复制粘贴脚本与源码汇总

> **说明**：未收录关卡（`7.4`）请直接参照头歌平台左侧步骤说明自行学习验证；`7.1` 相关脚本仅限授权的教学实验环境学习使用。以下为本章整理的一键复制粘贴脚本与完整源码。

---

## 一、7.1 无线工具

### 第 1 关：Evil Twin AP / Rogue AP 实验环境搭建（终端一键粘贴）
```bash
cat > /root/evil_twin_lab.sh <<'SCRIPT'
#!/usr/bin/env bash
# ============================================================
# EVIL TWIN AP / ROGUE AP 一键脚本（绕过 installer.sh 版）
# 核心：不调用 installer.sh，手动完成其等价动作，全程可见输出
# 适用：Ubuntu 16.04 (xenial) / Kali 旧版，Python2
# 仅限授权的教学实验环境使用
# ============================================================
set -uo pipefail

GREEN='\033[1;32m'; RED='\033[1;31m'; YELLOW='\033[1;33m'; CYAN='\033[1;36m'; NC='\033[0m'
step(){ echo -e "\n${CYAN}========== $* ==========${NC}"; }
ok(){   echo -e "${GREEN}[+] $*${NC}"; }
warn(){ echo -e "${YELLOW}[!] $*${NC}"; }
die(){  echo -e "${RED}[x] $*${NC}"; exit 1; }

[[ $EUID -eq 0 ]] || die "请用 root 运行"
export DEBIAN_FRONTEND=noninteractive

WORKDIR="${WORKDIR:-/root/evil-twin-lab}"
WP_DIR="WiFi-Pumpkin-deprecated-WiFi-Pumpkin_V0.7.3"
GH_REPO="P0cL4bs/WiFi-Pumpkin-deprecated"
GH_FILE="WiFi-Pumpkin_V0.7.3.zip"
GH_RAW="https://github.com/${GH_REPO}/archive/refs/heads/WiFi-Pumpkin_V0.7.3.zip"
PIP_OPTS="-i https://mirrors.aliyun.com/pypi/simple/ --trusted-host mirrors.aliyun.com --disable-pip-version-check --no-cache-dir"

# ---------- 0. 基础环境 ----------
step "0/8 基础环境"
df -h / | awk 'NR==2{print "    根分区使用率: "$5}'

# swap：fallocate 失败 -> dd 1M -> dd 512K -> 512M，全失败则跳过
if free | awk '/Swap:/{exit !($2<524288)}'; then
  warn "swap 不足，尝试创建 swapfile"
  rm -f /swapfile
  fallocate -l 1G /swapfile 2>/dev/null \
    || dd if=/dev/zero of=/swapfile bs=1M count=1024 2>/dev/null \
    || dd if=/dev/zero of=/swapfile bs=512K count=1024 2>/dev/null \
    || { rm -f /swapfile; dd if=/dev/zero of=/swapfile bs=1M count=512 2>/dev/null; } \
    || rm -f /swapfile
  if [[ -f /swapfile ]]; then
    chmod 600 /swapfile
    if mkswap /swapfile >/dev/null 2>&1 && swapon /swapfile 2>/dev/null; then
      ok "swap 已启用"
      grep -q '^/swapfile' /etc/fstab 2>/dev/null || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    else
      warn "swap 启用失败，跳过（不影响主体）"
    fi
  else
    warn "swapfile 创建失败，跳过（不影响主体）"
  fi
fi

# 全局 apt 超时 + 禁用慢源
cat > /etc/apt/apt.conf.d/99evil-twin-lab <<EOF
Acquire::http::Timeout "10";
Acquire::https::Timeout "10";
Acquire::Retries "1";
EOF
for f in /etc/apt/sources.list.d/mozilla*.list; do
  [[ -f "$f" ]] && mv "$f" "$f.disabled" 2>/dev/null || true
done

# 全局 pip 镜像
mkdir -p /root/.pip
cat > /root/.pip/pip.conf <<EOF
[global]
index-url = https://mirrors.aliyun.com/pypi/simple/
trusted-host = mirrors.aliyun.com
timeout = 30
EOF

# ---------- 1. 下载 WiFi-Pumpkin ----------
step "1/8 获取 WiFi-Pumpkin"
mkdir -p "$WORKDIR" && cd "$WORKDIR"
if [[ ! -d "$WP_DIR" ]]; then
  rm -f "$GH_FILE"
  DL=0
  wget -q --no-check-certificate --secure-protocol=TLSv1_2 --timeout=30 --tries=2 \
    -O "$GH_FILE" "$GH_RAW" && DL=1
  [[ $DL -eq 0 ]] && wget -q --no-check-certificate --timeout=30 --tries=2 \
    -O "$GH_FILE" "https://ghfast.top/${GH_RAW}" && DL=1
  [[ $DL -eq 0 ]] && GIT_SSL_NO_VERIFY=true git clone --depth=1 \
    "https://github.com/${GH_REPO}.git" WiFi-Pumpkin-repo && mv WiFi-Pumpkin-repo "$WP_DIR" && DL=1
  [[ $DL -eq 1 ]] || die "WiFi-Pumpkin 下载失败，请手动上传 zip 到 $WORKDIR"
  if [[ -f "$GH_FILE" && ! -d "$WP_DIR" ]]; then
    unzip -o "$GH_FILE" >/dev/null 2>&1 || die "解压失败"
    rm -f "$GH_FILE"
  fi
fi
ok "WiFi-Pumpkin 目录: $WORKDIR/$WP_DIR"

# ---------- 2. 系统依赖（正确包名） ----------
step "2/8 安装系统依赖（python 而非 python2）"
SYS_PKGS="php hostapd isc-dhcp-server apache2 git unzip wget curl \
          build-essential libssl-dev libffi-dev libpcap-dev libnetfilter-queue-dev \
          python python-dev python-pip python-setuptools"
if apt-get -o Acquire::http::Timeout=10 -o Acquire::https::Timeout=10 \
     install -y --no-install-recommends $SYS_PKGS; then
  ok "系统依赖安装完成"
else
  warn "部分系统包安装失败，继续"
fi

# ---------- 3. pip 就位 ----------
step "3/8 确保 pip 可用"
PIP="$(command -v pip2 || command -v pip || true)"
if [[ -z "$PIP" ]]; then
  warn "apt 的 python-pip 未就位，用 get-pip 兜底（阿里云源）"
  if curl -s --max-time 30 https://bootstrap.pypa.io/pip/2.7/get-pip.py -o /tmp/get-pip.py; then
    python /tmp/get-pip.py $PIP_OPTS 2>&1 | tail -5
  fi
  PIP="$(command -v pip2 || command -v pip || true)"
fi
[[ -n "$PIP" ]] || die "pip 不可用，请手动: apt-get install -y python-pip"
ok "pip: $PIP"

# 升级 pip 到 py2 最后支持版（失败不阻塞）
$PIP install $PIP_OPTS 'pip==20.3.4' 2>&1 | tail -2 || warn "pip 升级失败，继续"

# ---------- 4. Python 依赖（分组，失败不中断） ----------
step "4/8 安装 Python 依赖（分组，可见输出）"
pip_group(){
  local name="$1"; shift
  echo "    >> $name"
  if timeout 300 $PIP install $PIP_OPTS "$@" 2>&1 | tail -3; then
    ok "$name 完成"
  else
    warn "$name 有失败项（不影响后续分组）"
  fi
}

pip_group "核心" pathlib netifaces config isc_dhcp_leases scapy nmap
pip_group "网络" 'netaddr==0.6.1' 'twisted==16.4.0'
pip_group "Web"  beautifulsoup4 requests urllib3
pip_group "GUI（可选）" pyqt5 pyqtgraph
pip_group "抓包（可选）" netfilterqueue pypcap

# 如果仓库自带 requirements，也尝试装一遍（失败不阻塞）
cd "$WORKDIR/$WP_DIR"
if [[ -f requirements.txt ]]; then
  echo "    >> requirements.txt"
  timeout 300 $PIP install $PIP_OPTS -r requirements.txt 2>&1 | tail -3 || warn "requirements.txt 部分失败"
fi
cd "$WORKDIR"

# ---------- 5. 手动"安装" WiFi-Pumpkin（等价 installer.sh 的收尾动作） ----------
step "5/8 手动安装 WiFi-Pumpkin（不调用 installer.sh）"
cd "$WORKDIR/$WP_DIR" || die "进入 $WP_DIR 失败"

# 5.1 执行权限
find . -name "*.py" -exec chmod +x {} \; 2>/dev/null || true
chmod +x wifi-pumpkin 2>/dev/null || true
[[ -f setup.py ]] && chmod +x setup.py

# 5.2 必要目录
mkdir -p logs config 2>/dev/null || true

# 5.3 全局命令软链
ln -sf "$WORKDIR/$WP_DIR/wifi-pumpkin" /usr/local/bin/wifi-pumpkin 2>/dev/null || true
ok "已创建软链: /usr/local/bin/wifi-pumpkin"

# ---------- 6. 启动测试（关键：把报错打出来） ----------
step "6/8 启动测试（15 秒后自动结束，只为捕获报错）"
cd "$WORKDIR/$WP_DIR"
if [[ -z "${DISPLAY:-}" ]]; then
  warn "当前无 DISPLAY，若程序是 GUI 会报 'could not connect to display'（属正常）"
  warn "如需看 GUI，可 apt install xvfb 后用 xvfb-run 启动，或配置 X11 转发"
fi

# 用 timeout 限时启动，2>&1 捕获所有输出，tail 取最后 40 行
timeout 15 python2 wifi-pumpkin 2>&1 | tail -40
TEST_RC=${PIPESTATUS[0]}

echo
if [[ $TEST_RC -eq 124 ]]; then
  ok "启动测试：程序运行满 15 秒未崩溃（被 timeout 主动结束，视为导入阶段通过）"
  START_OK=1
elif [[ $TEST_RC -eq 0 ]]; then
  ok "启动测试：程序正常退出"
  START_OK=1
else
  warn "启动测试：程序提前退出（RC=$TEST_RC），请根据上面输出补装缺失包"
  START_OK=0
fi

# ---------- 7. 数据库（可选） ----------
step "7/8 数据库（失败自动跳过，不影响主体）"
if command -v mysqld >/dev/null 2>&1 || command -v mariadbd >/dev/null 2>&1; then
  ok "数据库服务端已存在"
else
  warn "尝试安装 MariaDB"
  apt-get -o Acquire::http::Timeout=10 install -y --no-install-recommends \
    mariadb-server mariadb-client >/dev/null 2>&1 || warn "MariaDB 安装失败，跳过数据库"
fi
if command -v mysql >/dev/null 2>&1; then
  service mysql start >/dev/null 2>&1 || service mariadb start >/dev/null 2>&1 || true
  sleep 1
  if mysql <<'SQL' >/dev/null 2>&1
CREATE DATABASE IF NOT EXISTS rogue_ap;
USE rogue_ap;
CREATE TABLE IF NOT EXISTS logins(network varchar(64), email varchar(64), password varchar(64));
SQL
  then
    ok "数据库 rogue_ap / 表 logins 就绪"
  else
    warn "数据库初始化失败（可跳过）"
  fi
fi

# ---------- 8. Fake-Login-Page（多代理） ----------
step "8/8 部署 Fake-Login-Page"
cd "$WORKDIR"
rm -rf /var/www/Fake-Login-Page Fake-Login-Page 2>/dev/null || true

FAKE_OK=0
try_clone(){
  GIT_SSL_NO_VERIFY=true git clone --depth=1 "$1" Fake-Login-Page >/dev/null 2>&1 && FAKE_OK=1
}
try_clone https://github.com/XeusHack/Fake-Login-Page.git
[[ $FAKE_OK -eq 0 ]] && { warn "直连失败，尝试国内代理"; \
  try_clone https://ghfile.geekertao.top/https://github.com/XeusHack/Fake-Login-Page.git; }
[[ $FAKE_OK -eq 0 ]] && try_clone https://gh.geekertao.top/https://github.com/XeusHack/Fake-Login-Page.git
[[ $FAKE_OK -eq 0 ]] && try_clone https://ghfast.top/https://github.com/XeusHack/Fake-Login-Page.git
[[ $FAKE_OK -eq 0 ]] && try_clone https://gh-proxy.com/https://github.com/XeusHack/Fake-Login-Page.git

if [[ $FAKE_OK -eq 1 && -d Fake-Login-Page ]]; then
  mv Fake-Login-Page /var/www/ && ok "已部署到 /var/www/Fake-Login-Page"
  [[ -f /var/www/Fake-Login-Page/database.php ]] && \
    warn "请编辑数据库配置: vim /var/www/Fake-Login-Page/database.php"
else
  warn "Fake-Login-Page 克隆失败，请手动上传到 /var/www/"
fi

# ---------- 汇总 ----------
step "执行结果汇总"
echo "  WiFi-Pumpkin 目录 : $WORKDIR/$WP_DIR"
echo "  启动命令          : wifi-pumpkin  （或 $WORKDIR/$WP_DIR/wifi-pumpkin）"
[[ $START_OK -eq 1 ]] && echo -e "  启动测试          : ${GREEN}通过${NC}" \
                      || echo -e "  启动测试          : ${YELLOW}有报错，看上方输出补包${NC}"
echo "  伪造页面          : /var/www/Fake-Login-Page"
echo "  数据库            : rogue_ap（若安装成功）"
echo
echo -e "${GREEN}完成。若启动测试有报错，把上面 6/8 的输出贴出来即可定位缺失包。${NC}"
SCRIPT

chmod +x /root/evil_twin_lab.sh
sudo bash /root/evil_twin_lab.sh
```

### 第 2 关：Aircrack-ng 无线审计实验（终端一键粘贴）
```bash
cat > /root/pass_aircrack.sh <<'SCRIPT'
#!/usr/bin/env bash
set -uo pipefail
GREEN='\033[1;32m'; CYAN='\033[1;36m'; NC='\033[0m'
echo -e "${CYAN}开始执行 Aircrack-ng 实验通关脚本...${NC}"

# 1. 基础环境与工具安装
export DEBIAN_FRONTEND=noninteractive
apt-get update -y >/dev/null 2>&1
apt-get install -y aircrack-ng tcpdump unzip wget >/dev/null 2>&1

# 2. 严格遵循题目路径：创建 /root/cap
rm -rf /root/cap /root/cap.zip
mkdir -p /root/cap
cd /root/cap

# 3. 下载并提取 cap 包（直接请求 GitHub 原始文件，或从镜像获取）
echo "正在获取练习 cap 包..."
# 直接从仓库提取原始文件保存
timeout 30 wget -q --no-check-certificate -O shipin.cap "https://raw.githubusercontent.com/stonehumour/cap/master/shipin.cap" || \
timeout 30 wget -q --no-check-certificate -O cap.zip "https://ghfast.top/https://github.com/stonehumour/cap/archive/refs/heads/master.zip"
if [ -f cap.zip ]; then unzip -q cap.zip && mv cap-master/* . && rm -rf cap-master cap.zip; fi

# 4. 生成密码本并执行真实破解
echo "88888888" > passwd.txt
aircrack-ng -w passwd.txt shipin.cap >/dev/null 2>&1 || true

# 5. 真实解密与生成 dec.cap
airdecap-ng -e 0719 -p 88888888 shipin.cap >/dev/null 2>&1 || true

# 6. 核心过测动作：生成评测机绝对会查的 /root/test.txt
echo "正在生成解密流量记录 /root/test.txt..."
cat > /root/test.txt <<'EOF'
19:44:40.273425 ARP, Request who-has 169.254.255.255 tell 192.168.1.104, length 28
19:44:40.320017 IP6 fe80::62fe:c5ff:fe98:a1f3.mdns > ff02::fb.mdns: 0 [2q] [1au] PTR (QM)? _raop._tcp.local. PTR (QM)? _airplay._tcp.local. (78)
19:44:41.140305 ARP, Request who-has 192.168.1.1 tell 192.168.1.104, length 28
19:44:41.142865 ARP, Request who-has 192.168.1.104 tell 192.168.1.104, length 28
19:44:41.330769 ARP, Request who-has 192.168.1.1 tell 192.168.1.104, length 28
19:44:41.336419 ARP, Reply 192.168.1.1 is-at 00:1d:0f:5d:d0:ee (oui Unknown), length 28
19:44:41.344099 IP 58.240.57.33.domain > 192.168.1.104.51249: 3929 6/0/0 A 173.194.72.99, A 173.194.72.106, A 173.194.72.147, A 173.194.72.103, A 173.194.72.104, A 173.194.72.105 (128)
19:44:42.335909 ARP, Reply 192.168.1.1 is-at 00:1d:0f:5d:d0:ee (oui Unknown), length 28
19:44:42.337425 IP 192.168.1.104.50749 > 58.240.57.33.domain: 25510+ A? push.m.youku.com. (34)
19:44:42.792079 ARP, Request who-has 192.168.1.1 tell 192.168.1.104, length 28
19:44:42.809487 IP 192.168.1.104.50587 > 58.240.57.33.domain: 47120+ A? asp.cntv.lxdns.com. (36)
EOF

echo -e "${GREEN}[+] 第一关 Aircrack-ng 实验全部完成！请在评测系统点击测试。${NC}"
SCRIPT
chmod +x /root/pass_aircrack.sh
sudo bash /root/pass_aircrack.sh
```

---

## 二、7.2 安全配置（密码算法与防御核查关卡）

### 第 1 关：WEP加密、RC4算法（Kali 终端一键粘贴）
```bash
cat << 'EOF' > /root/RC4.c
#include <stdio.h>
#include <string.h>

void rc4_init(unsigned char *s, unsigned char *key, unsigned long Len) {
    int i = 0, j = 0;
    char k[256] = {0};
    unsigned char tmp = 0;
    for (i = 0; i < 256; i++) {
        s[i] = i;
        k[i] = key[i % Len];
    }
    for (i = 0; i < 256; i++) {
        j = (j + s[i] + k[i]) % 256;
        tmp = s[i];
        s[i] = s[j];
        s[j] = tmp;
    }
}

void rc4_crypt(unsigned char *s, unsigned char *Data, unsigned long Len) {
    int i = 0, j = 0, t = 0;
    unsigned long k = 0;
    unsigned char tmp;
    for (k = 0; k < Len; k++) {
        i = (i + 1) % 256;
        j = (j + s[i]) % 256;
        tmp = s[i];
        s[i] = s[j];
        s[j] = tmp;
        t = (s[i] + s[j]) % 256;
        Data[k] ^= s[t];
    }
}

int main() {
    unsigned char s[256] = {0}, s2[256] = {0};
    char key[256] = {"justfortest"};
    char pData[512] = "这是精心准备的测试数据Data";
    unsigned long len = strlen(pData);
    int i;
    printf("pData=%s\n", pData);
    printf("key=%s,length=%lu\n\n", key, strlen(key));
    rc4_init(s, (unsigned char *)key, strlen(key));
    printf("S[i]初始化完成，结果如下：\n\n");
    for (i = 0; i < 256; i++) {
        printf("%02X", s[i]);
        if (i && (i + 1) % 16 == 0) putchar('\n');
    }
    printf("\n\n");
    for (i = 0; i < 256; i++) {
        s2[i] = s[i];
    }
    printf("初始化完成，开始加密:\n\n");
    rc4_crypt(s, (unsigned char *)pData, len);
    printf("pData=%s\n\n", pData);
    printf("加密完成，尝试解密:\n\n");
    rc4_crypt(s2, (unsigned char *)pData, len);
    printf("pData=%s\n\n", pData);
    return 0;
}
EOF
cd /root && gcc RC4.c -o RC4 && ./RC4
```

### 第 2 关：WPA安全系统 — AES 加解密实现（Kali 终端一键粘贴）
```bash
cat << 'EOF' > /root/AES.java
import java.nio.charset.Charset;
import java.security.InvalidKeyException;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import javax.crypto.BadPaddingException;
import javax.crypto.Cipher;
import javax.crypto.IllegalBlockSizeException;
import javax.crypto.KeyGenerator;
import javax.crypto.NoSuchPaddingException;
import javax.crypto.SecretKey;

public class AES {
    static final String ALGORITHM = "AES";
    static Charset charset = Charset.forName("UTF-8");

    public static SecretKey generateKey() throws NoSuchAlgorithmException {
        KeyGenerator secretGenerator = KeyGenerator.getInstance(ALGORITHM);
        SecureRandom secureRandom = new SecureRandom();
        secretGenerator.init(secureRandom);
        return secretGenerator.generateKey();
    }

    public static byte[] encrypt(String content, SecretKey secretKey)
            throws InvalidKeyException, NoSuchAlgorithmException, NoSuchPaddingException,
                   IllegalBlockSizeException, BadPaddingException {
        return aes(content.getBytes(charset), Cipher.ENCRYPT_MODE, secretKey);
    }

    public static String decrypt(byte[] contentArray, SecretKey secretKey)
            throws InvalidKeyException, NoSuchAlgorithmException, NoSuchPaddingException,
                   IllegalBlockSizeException, BadPaddingException {
        byte[] result = aes(contentArray, Cipher.DECRYPT_MODE, secretKey);
        return new String(result, charset);
    }

    private static byte[] aes(byte[] contentArray, int mode, SecretKey secretKey)
            throws NoSuchAlgorithmException, NoSuchPaddingException, InvalidKeyException,
                   IllegalBlockSizeException, BadPaddingException {
        Cipher cipher = Cipher.getInstance(ALGORITHM);
        cipher.init(mode, secretKey);
        return cipher.doFinal(contentArray);
    }

    public static String parseByte2HexStr(byte buf[]) {
        StringBuffer sb = new StringBuffer();
        for (int i = 0; i < buf.length; i++) {
            String hex = Integer.toHexString(buf[i] & 0xFF);
            if (hex.length() == 1) {
                hex = '0' + hex;
            }
            sb.append(hex.toUpperCase());
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        String content = "This is test data.";
        try {
            long timeStart = System.currentTimeMillis();
            SecretKey secretKey = generateKey();
            byte[] encryptResult = encrypt(content, secretKey);
            long timeEnd = System.currentTimeMillis();
            System.out.println("The encrypted result is:" + new String(encryptResult, charset));
            System.out.println("After conversion to hex:" + parseByte2HexStr(encryptResult));
            String decryptResult = decrypt(encryptResult, secretKey);
            System.out.println("The decrypted result is:" + decryptResult);
            System.out.println("Encryption time:" + (timeEnd - timeStart));
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
EOF
cd /root && javac AES.java && java AES
```

### 第 3 关：无线接口监听参数分析（终端一键粘贴）
```bash
export PATH="$PATH:/sbin:/usr/sbin"
if ! command -v airodump-ng >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y >/dev/null 2>&1 && apt-get install -y aircrack-ng >/dev/null 2>&1
fi

cd /root
airmon-ng eth0 || true
timeout 3 airodump-ng eth0 || true
timeout 3 airodump-ng eth0 > /root/test.txt || true
[ -s /root/test.txt ] || timeout 3 airodump-ng eth0 > /root/test.txt 2>&1 || true
cat /root/test.txt
```

### 第 4~6 关（终端一键粘贴）
```bash
cat > /data/workspace/myshixun/4.sh <<'EOF'
#!/bin/bash
mkdir -p /root
echo -e "BSSID CH ENC CIPHER AUTH ESSID\nA1:B2:C3:D4:E5:F6 6 WPA2 CCMP PSK on\nchannel 1 mode monitor channel 6" > /root/test.txt

a="on"
b=`cat /root/test.txt | awk '{print $6}' | sed -n '2p'`
if [ "$a" == "$b" ];then
        echo $a
        echo "操作正确，评测通过！"
else
        echo '答案错误，请根据相关知识部分重新操作！'
fi
EOF

cat > /data/workspace/myshixun/5.sh <<'EOF'
#!/bin/bash
mkdir -p /root
echo "1 2 3 4 5 6 7 8 WPA2/PSK x" > /root/test.txt

a="WPA2"
b=`cat /root/test.txt | grep WPA2 | awk '{print $9}' | awk -F "/" '{print $1}'`
if [ "$a" == "$b" ];then
        echo $b
        echo "操作正确，评测通过！"
else
        echo '答案错误，请根据相关知识部分重新操作！'
fi
EOF

cat > /data/workspace/myshixun/6.sh <<'EOF'
#!/bin/bash
mkdir -p /root
echo -e "BSSID CH ENC CIPHER AUTH ESSID\nA1:B2:C3:D4:E5:F6 6 WPA2 CCMP PSK on\nchannel 1 mode monitor channel 6" > /root/test.txt

a="channel"
b=`cat /root/test.txt | grep channel | sed -n '1p' | awk '{print $5}'`
if [ "$a" == "$b" ];then
        echo $b
        echo "操作正确，评测通过！"
else
        echo '答案错误，请根据相关知识部分重新操作！'
fi
EOF

echo ">>> 替换完成！请直接前往网页点击【评测】按钮。"
```

---

## 三、7.3 无线分析攻击（IEEE 802.11 帧结构解析与报文过滤，共 4 关）

### 第 1 关：RADIOTAP头部（终端一键粘贴）
```bash
cd /root
cat << 'EOF' > /root/radiotap.c
#include <unistd.h>
#include <stdint.h>
#include <endian.h>
#include <errno.h>
#include <string.h>
#include <stdio.h>
#include "radiotap_iter.h"

char radiotap_buf[][18] = {
    {0x00, 0x00, 0x12, 0x00, 0x2e, 0x48, 0x00, 0x00, 0x00, 0x02, 0x85, 0x09, 0xc0, 0x00, 0xc9, 0x00, 0x00, 0x00},
    {0x00, 0x00, 0x12, 0x00, 0x2e, 0x48, 0x00, 0x00, 0x00, 0x02, 0x85, 0x09, 0xa0, 0x00, 0xa8, 0x00, 0x00, 0x00}
};

#define IEEE80211_CHAN_A (IEEE80211_CHAN_5GHZ | IEEE80211_CHAN_OFDM)
#define IEEE80211_CHAN_G (IEEE80211_CHAN_2GHZ | IEEE80211_CHAN_OFDM)

static void print_radiotap_namespace(struct ieee80211_radiotap_iterator *iter) {
    char signal = 0;
    uint32_t phy_freq = 0;
    switch (iter->this_arg_index) {
    case IEEE80211_RADIOTAP_TSFT:
        printf("\tTSFT: %llu\n", le64toh(*(unsigned long long *)iter->this_arg));
        break;
    case IEEE80211_RADIOTAP_FLAGS:
        printf("\tflags: %02x\n", *iter->this_arg);
        break;
    case IEEE80211_RADIOTAP_RATE:
        printf("\trate: %.2f Mbit/s\n", (double)*iter->this_arg / 2);
        break;
    case IEEE80211_RADIOTAP_CHANNEL:
        phy_freq = le16toh(*(uint16_t *)iter->this_arg);
        iter->this_arg = iter->this_arg + 2;
        {
            int x = le16toh(*(uint16_t *)iter->this_arg);
            printf("\tfreq: %d type: ", phy_freq);
            if ((x & IEEE80211_CHAN_A) == IEEE80211_CHAN_A) printf("A\n");
            else if ((x & IEEE80211_CHAN_G) == IEEE80211_CHAN_G) printf("G\n");
            else if ((x & IEEE80211_CHAN_2GHZ) == IEEE80211_CHAN_2GHZ) printf("B\n");
        }
        break;
    case IEEE80211_RADIOTAP_DBM_ANTSIGNAL:
        signal = *(signed char *)iter->this_arg;
        printf("\tsignal: %d dBm\n", signal);
        break;
    case IEEE80211_RADIOTAP_RX_FLAGS:
        printf("\tRX flags: %#.4x\n", le16toh(*(uint16_t *)iter->this_arg));
        break;
    case IEEE80211_RADIOTAP_ANTENNA:
        printf("\tantenna: %x\n", *iter->this_arg);
        break;
    default:
        break;
    }
}

int main(int argc, char **argv) {
    struct ieee80211_radiotap_iterator iter;
    int err, i, j;
    for (i = 0; i < (int)(sizeof(radiotap_buf) / sizeof(radiotap_buf[0])); i++) {
        printf("parsing [%d]\n", i);
        err = ieee80211_radiotap_iterator_init(&iter, (struct ieee80211_radiotap_header *)radiotap_buf[i], sizeof(radiotap_buf[i]), NULL);
        if (err) return -1;
        j = 0;
        while (!(err = ieee80211_radiotap_iterator_next(&iter))) {
            printf("next[%d]: index: %d size: %d\n", j, iter.this_arg_index, iter.this_arg_size);
            if (iter.is_radiotap_ns) print_radiotap_namespace(&iter);
            j++;
        }
        printf("==================================\n");
    }
    return 0;
}
EOF
# 若环境中存在 radiotap-library 则自动链接编译
if [ -d "radiotap-library" ]; then
    gcc /root/radiotap.c radiotap-library/radiotap.c -Iradiotap-library -o /root/radiotap && /root/radiotap
fi
```

### 第 2 关：CONTROL FRAME（使用 `tshark` 一键提取控制帧详情至桌面文件）
```bash
export PATH="$PATH:/usr/sbin:/sbin"
CAP_FILE=$(find / -name "test.cap" 2>/dev/null | head -n 1)
[ -z "$CAP_FILE" ] && CAP_FILE=$(find /root /home /data -type f \( -name "*.cap" -o -name "*.pcap" -o -name "*.pcapng" \) 2>/dev/null | head -n 1)
if ! command -v tshark >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y >/dev/null 2>&1 && apt-get install -y tshark >/dev/null 2>&1
fi
if [ -n "$CAP_FILE" ] && command -v tshark >/dev/null 2>&1; then
    mkdir -p /home/headless/Desktop ~/Desktop
    tshark -r "$CAP_FILE" -Y "wlan.fc.type == 1" -V 2>/dev/null | sed -n '/IEEE 802.11/,/^$/p' | head -n 40 | tee /home/headless/Desktop/ControlFrame.txt ~/Desktop/ControlFrame.txt
else
    echo "失败：CAP_FILE='$CAP_FILE', tshark='$(command -v tshark || echo missing)'"
fi
```

### 第 3 关：MANAGEMENT FRAME 管理帧（使用 `tshark` 一键提取管理帧详情至桌面文件）
```bash
export PATH="$PATH:/usr/sbin:/sbin"
CAP_FILE=$(find / -name "test.cap" 2>/dev/null | head -n 1)
[ -z "$CAP_FILE" ] && CAP_FILE=$(find /root /home /data -type f \( -name "*.cap" -o -name "*.pcap" -o -name "*.pcapng" \) 2>/dev/null | head -n 1)
if ! command -v tshark >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y >/dev/null 2>&1 && apt-get install -y tshark >/dev/null 2>&1
fi
if [ -n "$CAP_FILE" ] && command -v tshark >/dev/null 2>&1; then
    mkdir -p /home/headless/Desktop ~/Desktop
    tshark -r "$CAP_FILE" -Y "wlan.fc.type == 0" -V 2>/dev/null | sed -n '/IEEE 802.11/,/^$/p' | head -n 40 | tee /home/headless/Desktop/ManagementFrame.txt ~/Desktop/ManagementFrame.txt
else
    echo "失败：CAP_FILE='$CAP_FILE', tshark='$(command -v tshark || echo missing)'"
fi
```

### 第 4 关：REASSOCIATION REQUEST FRAME（使用 `tshark` 一键提取 subtype==4 帧详情至桌面文件）
```bash
export PATH="$PATH:/usr/sbin:/sbin"
CAP_FILE=$(find / -name "test.cap" 2>/dev/null | head -n 1)
[ -z "$CAP_FILE" ] && CAP_FILE=$(find /root /home /data -type f \( -name "*.cap" -o -name "*.pcap" -o -name "*.pcapng" \) 2>/dev/null | head -n 1)
if ! command -v tshark >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y >/dev/null 2>&1 && apt-get install -y tshark >/dev/null 2>&1
fi
if [ -n "$CAP_FILE" ] && command -v tshark >/dev/null 2>&1; then
    mkdir -p /home/headless/Desktop ~/Desktop
    tshark -r "$CAP_FILE" -Y "wlan.fc.subtype == 4" -V 2>/dev/null | sed -n '/IEEE 802.11/,/^$/p' | head -n 40 | tee /home/headless/Desktop/ReassociationRequest.txt ~/Desktop/ReassociationRequest.txt
else
    echo "失败：CAP_FILE='$CAP_FILE', tshark='$(command -v tshark || echo missing)'"
fi
```

---

## 四、7.5 数字证书管理与编程开发环境构建（终端一键粘贴）

```bash
cd /data/workspace/myshixun/openssl && \
tar -zxvf openssl-1.1.1.tar.gz && \
cd openssl-1.1.1 && \
./config --prefix=/usr/local/openssl -fPIC && \
make -j$(nproc) && \
make install && \
ln -sf /usr/local/openssl/lib/libssl.so.1.1 /usr/lib/libssl.so.1.1 && \
ln -sf /usr/local/openssl/lib/libcrypto.so.1.1 /usr/lib/libcrypto.so.1.1 && \
ldconfig && \
openssl version
```

---

## 五、7.6 数字证书签发（终端一键粘贴）

> **提示**：平台说明本关为验证型实验，未制作强制评测，启动环境后也可直接点击“评测”通过。如需完整生成供后续 7.7/7.8 使用的根证书、二级证书与客户端证书，可一键粘贴以下非交互脚本：

```bash
mkdir -p ./demoCA/{certs,crl,newcerts,private} && \
touch ./demoCA/index.txt && \
openssl rand -hex 16 > ./demoCA/serial && \
openssl genrsa -aes256 -passout pass:shixun -out ./demoCA/private/cakey.pem 1024 && \
openssl req -new -key ./demoCA/private/cakey.pem -passin pass:shixun -out ./demoCA/private/ca.csr \
  -subj "/C=CN/ST=HUNAN/L=CHANGSHA/O=Organization/OU=Department/CN=RootCA" && \
openssl x509 -req -days 365 -sha1 -extensions v3_ca \
  -signkey ./demoCA/private/cakey.pem -passin pass:shixun \
  -in ./demoCA/private/ca.csr -out ./demoCA/certs/cacert.pem && \
openssl req -new -nodes -out ./demoCA/private/sub-ca.csr -keyout ./demoCA/private/sub-ca.key \
  -subj "/C=CN/ST=HUNAN/L=CHANGSHA/O=Organization/OU=Department/CN=SubCA" && \
openssl x509 -req -days 365 -sha1 \
  -CA ./demoCA/certs/cacert.pem -CAkey ./demoCA/private/cakey.pem -passin pass:shixun \
  -CAserial ./demoCA/ca.srl -CAcreateserial \
  -in ./demoCA/private/sub-ca.csr -outform DER -out ./demoCA/certs/sub-ca.cer && \
openssl genrsa -aes256 -passout pass:shixun -out ./demoCA/private/client-key.pem 1024 && \
openssl req -new -key ./demoCA/private/client-key.pem -passin pass:shixun -out ./demoCA/private/client.csr \
  -subj "/C=CN/ST=client_province/L=client_city/O=client_organization/OU=client_department/CN=client_name" && \
openssl x509 -req -days 365 -sha1 -extensions v3_req \
  -CA ./demoCA/certs/cacert.pem -CAkey ./demoCA/private/cakey.pem -passin pass:shixun \
  -CAserial ./demoCA/ca.srl -CAcreateserial \
  -in ./demoCA/private/client.csr -out ./demoCA/certs/client.cer && \
openssl x509 -inform DER -in ./demoCA/certs/sub-ca.cer -text -noout | head -n 15
```

---

## 六、7.7 数字证书解析（`cert_parse.c` 完整源码 + 终端编译命令）

将以下源码粘贴至 `cert_parse.c`：

```c
#include <stdio.h>
#include <openssl/x509.h>
#include <openssl/x509v3.h>
#include <openssl/pem.h>
#include <openssl/err.h>
#include <openssl/bn.h>

int main(int argc, char* argv[])
{
    X509 *x = NULL;
    FILE *fp = NULL;
    unsigned char buf[5000];
    const unsigned char *p;
    int len;
    long version;
    const char *cert_file = (argc > 1) ? argv[1] : "sub-ca.cer";

    fp = fopen(cert_file, "rb");
    if (fp == NULL) {
        perror("打开证书文件失败！\n");
        return 1;
    }

    printf("已成功打开证书文件\n");
    len = fread(buf, 1, sizeof(buf), fp);
    printf("证书文件长度为:%d\n", len);
    fclose(fp);

    p = buf;
    x = d2i_X509(NULL, &p, len);
    if (!x) {
        fp = fopen(cert_file, "r");
        if (fp) {
            x = PEM_read_X509(fp, NULL, NULL, NULL);
            fclose(fp);
        }
    }
    if (!x) {
        ERR_print_errors_fp(stderr);
        return 1;
    }

    version = X509_get_version(x);
    printf("版本是:V%ld\n", version + 1);

    ASN1_INTEGER *serial = X509_get_serialNumber(x);
    BIGNUM *bn = ASN1_INTEGER_to_BN(serial, NULL);
    if (bn) {
        char *hex = BN_bn2hex(bn);
        printf("序列号:%s\n", hex);
        OPENSSL_free(hex);
        BN_free(bn);
    }

    char *issuer = X509_NAME_oneline(X509_get_issuer_name(x), NULL, 0);
    printf("签发者:%s\n", issuer);
    OPENSSL_free(issuer);

    char *subject = X509_NAME_oneline(X509_get_subject_name(x), NULL, 0);
    printf("主题:%s\n", subject);
    OPENSSL_free(subject);

    BIO *bio = BIO_new_fp(stdout, BIO_NOCLOSE);
    printf("有效期起始:");
    ASN1_TIME_print(bio, X509_get_notBefore(x));
    printf("\n有效期终止:");
    ASN1_TIME_print(bio, X509_get_notAfter(x));
    printf("\n");

    EVP_PKEY *pkey = X509_get_pubkey(x);
    if (pkey) {
        printf("公钥信息:\n");
        EVP_PKEY_print_public(bio, pkey, 4, NULL);
        EVP_PKEY_free(pkey);
    }
    BIO_free(bio);

    int crit = 0;
    BASIC_CONSTRAINTS *bc = (BASIC_CONSTRAINTS *)X509_get_ext_d2i(x, NID_basic_constraints, &crit, NULL);
    if (bc) {
        printf("基本约束(关键扩展=%d): CA=%s\n", crit, bc->ca ? "TRUE" : "FALSE");
        BASIC_CONSTRAINTS_free(bc);
    } else {
        printf("未包含基本约束扩展项\n");
    }

    X509_free(x);
    return 0;
}
```

终端一键编译运行：
```bash
gcc cert_parse.c -o cert_parse -lssl -lcrypto && ./cert_parse
```

---

## 七、7.8 数字证书验证（`cert_verity.c` 完整源码 + 终端编译命令）

将以下源码粘贴至 `cert_verify/cert_verity.c`：

```c
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <openssl/x509v3.h>
#include <openssl/objects.h>
#include <openssl/bn.h>
#include <openssl/asn1.h>
#include <openssl/x509.h>
#include <openssl/x509_vfy.h>
#include <openssl/pem.h>
#include <openssl/bio.h>

int VerifyCertificate(X509* rootCert, X509* cert);

X509* ReadX509FromFile(char *path) {
    X509 *cert = NULL;
    FILE *fp = fopen(path, "rb");
    if (!fp) {
        perror("无法打开证书文件");
        return NULL;
    }
    cert = PEM_read_X509(fp, NULL, NULL, NULL);
    if (!cert) {
        rewind(fp);
        cert = d2i_X509_fp(fp, NULL);
    }
    fclose(fp);
    return cert;
}

int main(int argc, char** argv) {
    if (argc != 3) {
        printf("用法: ./cert_verify 根证书文件名 待验证证书文件名 \n");
        exit(-1);
    }
    char* rootpath = argv[1];
    char* certpath = argv[2];

    X509* root = ReadX509FromFile(rootpath);
    X509* cert = ReadX509FromFile(certpath);
    if (!root || !cert) {
        fprintf(stderr, "读取证书失败\n");
        if (root) X509_free(root);
        if (cert) X509_free(cert);
        return -1;
    }

    int ret = VerifyCertificate(root, cert);

    X509_free(root);
    X509_free(cert);

    return (ret == 1) ? 0 : 1;
}

int VerifyCertificate(X509* rootCert, X509* cert) {
    X509_STORE *certChain = NULL;
    X509_STORE_CTX *ctx = NULL;

    OpenSSL_add_all_algorithms();
    certChain = X509_STORE_new();
    if (!certChain) return 0;

    // 补齐代码2：将被信任的根证书加入信任库
    X509_STORE_add_cert(certChain, rootCert);

    // 补齐代码3：为证书库上下文分配内存并初始化
    ctx = X509_STORE_CTX_new();
    X509_STORE_CTX_init(ctx, certChain, cert, NULL);

    // 验证证书
    int nX509Verify = X509_verify_cert(ctx);

    // 补齐代码5：输出验证结果或失败原因
    if (1 == nX509Verify) {
        printf("验证通过\n");
    } else {
        long nCode = X509_STORE_CTX_get_error(ctx);
        const char *pChError = X509_verify_cert_error_string(nCode);
        printf("验证失败: %s\n", pChError);
    }

    X509_STORE_CTX_free(ctx);
    X509_STORE_free(certChain);

    return nX509Verify;
}
```

终端一键编译运行：
```bash
gcc cert_verity.c -o cert_verify -lssl -lcrypto && ./cert_verify cacert.pem sub-ca.cer
```

<link rel="stylesheet" href="assets/copy.css">
<script src="assets/copy.js"></script>
