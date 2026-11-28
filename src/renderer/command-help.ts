export type CommandRisk = "known" | "caution" | "danger";

export interface CommandHint {
  command: string;
  summary: string;
  usage: string;
  example: string;
  details: string;
  risk: CommandRisk;
  warning?: string;
}

interface CommandEntry extends Omit<
  CommandHint,
  "command" | "risk" | "warning"
> {
  name: string;
  baseRisk?: Exclude<CommandRisk, "danger">;
}

const entries: CommandEntry[] = [
  [
    "ls",
    "Показывает содержимое папки",
    "ls [параметры] [путь]",
    "ls -lah",
    "Ключ -l показывает подробности, -a — скрытые файлы, -h — удобные размеры.",
  ],
  [
    "cd",
    "Переходит в другую папку",
    "cd [путь]",
    "cd /var/log",
    "Без пути переходит в домашнюю папку. cd .. поднимается на уровень выше.",
  ],
  [
    "pwd",
    "Показывает текущую папку",
    "pwd",
    "pwd",
    "Полезно перед командами, которые изменяют или удаляют файлы.",
  ],
  [
    "mkdir",
    "Создаёт папку",
    "mkdir [параметры] имя",
    "mkdir -p app/config",
    "Ключ -p создаёт недостающие родительские папки.",
  ],
  [
    "touch",
    "Создаёт пустой файл или обновляет его время",
    "touch файл",
    "touch notes.txt",
    "Существующее содержимое файла не изменяется.",
  ],
  [
    "cp",
    "Копирует файлы и папки",
    "cp [параметры] источник назначение",
    "cp -a config config.bak",
    "Ключ -a сохраняет структуру и атрибуты; проверяйте путь назначения.",
  ],
  [
    "mv",
    "Перемещает или переименовывает",
    "mv источник назначение",
    "mv old.conf new.conf",
    "Существующий файл назначения может быть заменён.",
  ],
  [
    "rm",
    "Удаляет файлы и папки",
    "rm [параметры] путь",
    "rm old.log",
    "Удаление обычно не попадает в корзину и может быть необратимым.",
    "caution",
  ],
  [
    "rmdir",
    "Удаляет пустую папку",
    "rmdir папка",
    "rmdir old-folder",
    "Сработает только для пустой папки.",
    "caution",
  ],
  [
    "ln",
    "Создаёт ссылку",
    "ln [параметры] цель ссылка",
    "ln -s /opt/app/current app",
    "Ключ -s создаёт символическую ссылку.",
  ],
  [
    "cat",
    "Выводит содержимое файла",
    "cat файл",
    "cat /etc/os-release",
    "Для больших файлов удобнее less.",
  ],
  [
    "less",
    "Открывает постраничный просмотр",
    "less файл",
    "less /var/log/syslog",
    "Навигация: стрелки/PageUp/PageDown, поиск — /текст, выход — q.",
  ],
  [
    "head",
    "Показывает начало файла",
    "head [-n число] файл",
    "head -n 20 app.log",
    "По умолчанию выводит первые 10 строк.",
  ],
  [
    "tail",
    "Показывает конец файла",
    "tail [параметры] файл",
    "tail -f app.log",
    "Ключ -f продолжает показывать новые строки; остановка — Ctrl+C.",
  ],
  [
    "grep",
    "Ищет строки по шаблону",
    "grep [параметры] шаблон [файл]",
    'grep -Rni "error" /var/log/app',
    "Полезные ключи: -i без учёта регистра, -n номера строк, -R рекурсивно.",
  ],
  [
    "find",
    "Ищет файлы и папки",
    "find путь условия",
    'find /var/log -name "*.log"',
    "Сначала ограничьте область поиска путём, чтобы не обходить всю систему.",
  ],
  [
    "which",
    "Показывает путь исполняемой команды",
    "which команда",
    "which nginx",
    "Для shell-функций и алиасов точнее использовать type.",
  ],
  [
    "type",
    "Объясняет, как shell понимает имя команды",
    "type имя",
    "type ls",
    "Показывает алиасы, функции, встроенные и внешние команды.",
  ],
  [
    "file",
    "Определяет тип файла",
    "file путь",
    "file archive.tar.gz",
    "Определение основано на содержимом, а не только на расширении.",
  ],
  [
    "stat",
    "Показывает подробные сведения о файле",
    "stat путь",
    "stat app.conf",
    "Выводит размер, права, владельца и временные метки.",
  ],
  [
    "du",
    "Показывает занятое файлами место",
    "du [параметры] путь",
    "du -sh /var/log",
    "Ключ -s даёт итог, -h — удобные единицы.",
  ],
  [
    "df",
    "Показывает свободное место файловых систем",
    "df [параметры]",
    "df -h",
    "Если место закончилось, дополнительно проверьте inode командой df -i.",
  ],
  [
    "free",
    "Показывает использование памяти",
    "free [параметры]",
    "free -h",
    "Столбец available лучше отражает реально доступную память.",
  ],
  [
    "uptime",
    "Показывает время работы и нагрузку",
    "uptime",
    "uptime",
    "Три значения load average относятся к 1, 5 и 15 минутам.",
  ],
  [
    "uname",
    "Показывает сведения о ядре",
    "uname [параметры]",
    "uname -a",
    "Ключ -a выводит все основные сведения.",
  ],
  [
    "hostname",
    "Показывает или меняет имя узла",
    "hostname [имя]",
    "hostname",
    "Изменение имени требует прав администратора и зависит от системы.",
    "caution",
  ],
  [
    "whoami",
    "Показывает текущего пользователя",
    "whoami",
    "whoami",
    "Полезно перед административными командами.",
  ],
  [
    "id",
    "Показывает пользователя и его группы",
    "id [пользователь]",
    "id nginx",
    "Числовые UID/GID определяют владельцев и разрешения.",
  ],
  [
    "who",
    "Показывает вошедших пользователей",
    "who",
    "who",
    "Для более подробной активности используйте w.",
  ],
  [
    "w",
    "Показывает пользователей и их процессы",
    "w",
    "w",
    "Также показывает нагрузку и время бездействия.",
  ],
  [
    "ps",
    "Показывает процессы",
    "ps [параметры]",
    "ps aux",
    "Для поиска процесса часто используют ps aux | grep имя.",
  ],
  [
    "top",
    "Показывает процессы в реальном времени",
    "top",
    "top",
    "Выход — q. Если установлен htop, он обычно удобнее.",
  ],
  [
    "htop",
    "Интерактивно показывает процессы",
    "htop",
    "htop",
    "Стрелки выбирают процесс, F9 завершает его, F10 закрывает программу.",
  ],
  [
    "pgrep",
    "Ищет PID по имени процесса",
    "pgrep [параметры] имя",
    "pgrep -a nginx",
    "Ключ -a показывает PID вместе с командной строкой.",
  ],
  [
    "kill",
    "Посылает сигнал процессу",
    "kill [-сигнал] PID",
    "kill -TERM 1234",
    "Сначала используйте TERM; KILL не даёт процессу корректно завершиться.",
    "caution",
  ],
  [
    "pkill",
    "Посылает сигнал процессам по имени",
    "pkill [параметры] имя",
    "pkill -TERM worker",
    "Может затронуть несколько процессов; сначала проверьте pgrep -a.",
    "caution",
  ],
  [
    "chmod",
    "Изменяет права доступа",
    "chmod [параметры] режим путь",
    "chmod 640 app.conf",
    "Ошибочные права могут открыть данные или нарушить запуск службы.",
    "caution",
  ],
  [
    "chown",
    "Изменяет владельца файла",
    "chown [параметры] владелец[:группа] путь",
    "chown root:nginx app.conf",
    "Рекурсивное изменение владельца требует особенно внимательной проверки пути.",
    "caution",
  ],
  [
    "sudo",
    "Запускает команду с повышенными правами",
    "sudo команда",
    "sudo systemctl status nginx",
    "Команда после sudo может изменить всю систему, поэтому проверяйте её полностью.",
    "caution",
  ],
  [
    "su",
    "Переключает пользователя",
    "su [-] [пользователь]",
    "su - root",
    "С дефисом загружается окружение целевого пользователя.",
    "caution",
  ],
  [
    "systemctl",
    "Управляет службами systemd",
    "systemctl действие служба",
    "systemctl status nginx",
    "Безопасно начинайте со status. start/stop/restart изменяют состояние службы.",
  ],
  [
    "journalctl",
    "Просматривает журнал systemd",
    "journalctl [параметры]",
    "journalctl -u nginx -n 100",
    "Ключ -u выбирает службу, -f следит за новыми записями.",
  ],
  [
    "dmesg",
    "Показывает сообщения ядра",
    "dmesg [параметры]",
    "dmesg -T | tail",
    "Доступ может быть ограничен; -T преобразует время в читаемый вид.",
  ],
  [
    "apt",
    "Управляет пакетами Debian/Ubuntu",
    "apt действие [пакет]",
    "sudo apt update",
    "update обновляет список, install устанавливает, remove удаляет пакет.",
  ],
  [
    "apt-get",
    "Управляет пакетами в сценариях",
    "apt-get действие [пакет]",
    "sudo apt-get update",
    "Для интерактивной работы обычно удобнее apt.",
  ],
  [
    "dnf",
    "Управляет пакетами Fedora/RHEL",
    "dnf действие [пакет]",
    "sudo dnf install nginx",
    "Установка и удаление изменяют систему.",
    "caution",
  ],
  [
    "yum",
    "Управляет пакетами RHEL/CentOS",
    "yum действие [пакет]",
    "sudo yum update",
    "В современных системах часто является совместимым интерфейсом dnf.",
    "caution",
  ],
  [
    "pacman",
    "Управляет пакетами Arch Linux",
    "pacman действие [пакет]",
    "sudo pacman -Syu",
    "Обновление системы изменяет много пакетов; прочитайте список перед подтверждением.",
    "caution",
  ],
  [
    "curl",
    "Передаёт данные по URL",
    "curl [параметры] URL",
    "curl -I https://example.com",
    "Не передавайте токены в командной строке. Не запускайте скачанный код без проверки.",
  ],
  [
    "wget",
    "Скачивает файлы по URL",
    "wget [параметры] URL",
    "wget https://example.com/file.tar.gz",
    "Проверяйте источник и контрольную сумму загруженных файлов.",
  ],
  [
    "ssh",
    "Подключается к серверу по SSH",
    "ssh [параметры] user@host",
    "ssh admin@example.com",
    "При первом подключении сверяйте отпечаток ключа сервера.",
  ],
  [
    "scp",
    "Копирует файлы через SSH",
    "scp источник назначение",
    "scp file.txt user@host:/tmp/",
    "Проверьте направление и путь назначения перед копированием.",
  ],
  [
    "rsync",
    "Синхронизирует файлы",
    "rsync [параметры] источник назначение",
    "rsync -avh src/ host:/srv/app/",
    "Ключ --delete удаляет лишние файлы назначения и требует осторожности.",
    "caution",
  ],
  [
    "ip",
    "Показывает и настраивает сеть",
    "ip объект действие",
    "ip addr show",
    "Просмотр безопасен; команды add/del/link set изменяют сеть.",
  ],
  [
    "ss",
    "Показывает сетевые соединения и порты",
    "ss [параметры]",
    "ss -lntp",
    "Ключи -l слушающие, -n числовые адреса, -t TCP, -p процессы.",
  ],
  [
    "ping",
    "Проверяет доступность узла",
    "ping [параметры] адрес",
    "ping -c 4 1.1.1.1",
    "Некоторые серверы блокируют ICMP, поэтому отсутствие ответа не всегда означает недоступность.",
  ],
  [
    "traceroute",
    "Показывает маршрут до узла",
    "traceroute адрес",
    "traceroute example.com",
    "Часть промежуточных узлов может не отвечать.",
  ],
  [
    "dig",
    "Запрашивает DNS",
    "dig [параметры] имя",
    "dig example.com A",
    "Краткий ответ: dig +short example.com.",
  ],
  [
    "nslookup",
    "Запрашивает DNS",
    "nslookup имя",
    "nslookup example.com",
    "Для подробной диагностики обычно удобнее dig.",
  ],
  [
    "tar",
    "Создаёт и распаковывает архивы",
    "tar [параметры] архив [файлы]",
    "tar -xzf archive.tar.gz",
    "Перед распаковкой можно посмотреть список: tar -tzf archive.tar.gz.",
  ],
  [
    "gzip",
    "Сжимает файл",
    "gzip [параметры] файл",
    "gzip app.log",
    "Обычно заменяет исходный файл на файл с расширением .gz.",
  ],
  [
    "unzip",
    "Распаковывает ZIP",
    "unzip архив [-d папка]",
    "unzip app.zip -d app",
    "Перед распаковкой можно посмотреть список ключом -l.",
  ],
  [
    "git",
    "Управляет версиями файлов",
    "git действие [параметры]",
    "git status",
    "Начинайте с status и diff; reset --hard может удалить локальные изменения.",
  ],
  [
    "docker",
    "Управляет контейнерами Docker",
    "docker объект действие",
    "docker ps",
    "Команды rm, system prune и удаление томов могут уничтожить данные.",
  ],
  [
    "docker-compose",
    "Управляет группой контейнеров",
    "docker-compose действие",
    "docker-compose ps",
    "В новых версиях используется форма docker compose.",
  ],
  [
    "kubectl",
    "Управляет ресурсами Kubernetes",
    "kubectl действие ресурс",
    "kubectl get pods",
    "Перед изменениями проверьте текущий context и namespace.",
    "caution",
  ],
  [
    "nano",
    "Открывает простой терминальный редактор",
    "nano файл",
    "nano app.conf",
    "Сохранить: Ctrl+O, выйти: Ctrl+X.",
  ],
  [
    "vim",
    "Открывает редактор Vim",
    "vim файл",
    "vim app.conf",
    "Нажмите i для ввода, Esc затем :wq для сохранения и выхода, :q! для выхода без сохранения.",
  ],
  [
    "echo",
    "Выводит текст или значение переменной",
    "echo [текст]",
    'echo "$HOME"',
    "Перенаправление > заменяет файл, а >> добавляет в конец.",
  ],
  [
    "printf",
    "Форматированно выводит текст",
    "printf формат [значения]",
    "printf '%s\\n' \"готово\"",
    "Надёжнее echo для сложного форматирования.",
  ],
  [
    "env",
    "Показывает окружение или запускает с переменными",
    "env [NAME=value] [команда]",
    "env LANG=C date",
    "Окружение может содержать чувствительные значения; не публикуйте вывод целиком.",
  ],
  [
    "export",
    "Задаёт переменную окружения shell",
    "export NAME=value",
    "export EDITOR=nano",
    "Не вводите секреты в командной строке на общем компьютере.",
  ],
  [
    "history",
    "Показывает историю команд",
    "history",
    "history | tail",
    "История может содержать пути и случайно введённые секреты.",
  ],
  [
    "date",
    "Показывает дату и время",
    "date [параметры]",
    "date -Is",
    "Изменение системного времени требует прав и может нарушить службы.",
  ],
  [
    "watch",
    "Периодически повторяет команду",
    "watch [параметры] команда",
    "watch -n 2 df -h",
    "Остановка — Ctrl+C.",
  ],
  [
    "screen",
    "Управляет постоянными терминальными сессиями",
    "screen [параметры]",
    "screen -S work",
    "Отсоединиться: Ctrl+A затем D; вернуться: screen -r work.",
  ],
  [
    "tmux",
    "Управляет терминальными сессиями",
    "tmux [действие]",
    "tmux new -s work",
    "Отсоединиться: Ctrl+B затем D; вернуться: tmux attach -t work.",
  ],
  [
    "crontab",
    "Редактирует расписание cron",
    "crontab [параметры]",
    "crontab -l",
    "Сначала просмотрите -l; crontab -r удаляет расписание.",
    "caution",
  ],
  [
    "mount",
    "Подключает файловую систему",
    "mount [устройство] [папка]",
    "mount | column -t",
    "Изменение подключений требует прав и может повлиять на данные.",
    "caution",
  ],
  [
    "umount",
    "Отключает файловую систему",
    "umount путь",
    "sudo umount /mnt/data",
    "Убедитесь, что файлы не используются и записи завершены.",
    "caution",
  ],
  [
    "dd",
    "Низкоуровнево копирует данные",
    "dd if=источник of=назначение",
    "dd if=image.iso of=/dev/sdX status=progress",
    "Ошибка в of= может безвозвратно перезаписать диск.",
    "caution",
  ],
  [
    "mkfs",
    "Создаёт файловую систему",
    "mkfs.тип устройство",
    "mkfs.ext4 /dev/sdX1",
    "Уничтожает существующие данные на выбранном разделе.",
    "caution",
  ],
  [
    "fdisk",
    "Изменяет таблицу разделов",
    "fdisk устройство",
    "fdisk -l",
    "Просмотр -l безопасен; запись новой таблицы может сделать данные недоступными.",
    "caution",
  ],
  [
    "parted",
    "Управляет разделами диска",
    "parted устройство",
    "parted -l",
    "Изменение границ и таблицы разделов может уничтожить данные.",
    "caution",
  ],
  [
    "reboot",
    "Перезагружает систему",
    "reboot",
    "sudo reboot",
    "Прерывает все работающие службы и подключения.",
    "caution",
  ],
  [
    "shutdown",
    "Останавливает или перезагружает систему",
    "shutdown [параметры] время",
    "sudo shutdown -r +5",
    "Уведомите пользователей и сохраните данные перед выполнением.",
    "caution",
  ],
].map(([name, summary, usage, example, details, baseRisk]) => ({
  name,
  summary,
  usage,
  example,
  details,
  baseRisk,
})) as CommandEntry[];

const commands = new Map(entries.map((entry) => [entry.name, entry]));
const prefixes = new Set(["command", "nohup", "time"]);

export function advanceCommandLine(current: string, data: string): string {
  let next = current;
  for (const char of data) {
    if (
      char === "\r" ||
      char === "\n" ||
      char === "\u0003" ||
      char === "\u0004"
    ) {
      next = "";
    } else if (char === "\u007f" || char === "\b") {
      next = [...next].slice(0, -1).join("");
    } else if (char === "\t" || char === "\u001b" || char.charCodeAt(0) < 32) {
      return "";
    } else if (next.length < 512) {
      next += char;
    }
  }
  return next;
}

function commandToken(line: string) {
  const tokens = line.trimStart().split(/\s+/).filter(Boolean);
  let elevated = false;
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token === "sudo") {
      elevated = true;
      index += 1;
      while (tokens[index]?.startsWith("-")) {
        const option = tokens[index++];
        if (["-u", "--user", "-g", "--group"].includes(option)) index += 1;
      }
      continue;
    }
    if (token === "env") {
      index += 1;
      while (
        tokens[index] &&
        (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[index]) ||
          tokens[index].startsWith("-"))
      )
        index += 1;
      continue;
    }
    if (prefixes.has(token)) {
      index += 1;
      while (tokens[index]?.startsWith("-")) index += 1;
      continue;
    }
    return { token: token.replace(/^.*\//, ""), elevated };
  }
  return { token: "", elevated };
}

function riskFor(
  command: string,
  line: string,
  elevated: boolean,
  baseRisk?: CommandEntry["baseRisk"],
): Pick<CommandHint, "risk" | "warning"> {
  const normalized = line.trim().replace(/\s+/g, " ");
  const danger =
    (command === "rm" &&
      /\brm\b[^\n]*(?:-[^ ]*r[^ ]*f|-[^ ]*f[^ ]*r)[^\n]*(?:\s\/\s*$|\s\/\*|\s~\/\*|\s\$HOME(?:\/\*)?)/i.test(
        normalized,
      )) ||
    (["dd", "mkfs", "wipefs", "parted"].includes(command) &&
      !/\s(?:--help|-h|--version)\b/.test(normalized)) ||
    ["reboot", "shutdown", "poweroff", "halt"].includes(command) ||
    (command === "docker" && /\bdocker\s+system\s+prune\b/.test(normalized)) ||
    (command === "git" && /\bgit\s+reset\s+--hard\b/.test(normalized)) ||
    (command === "rsync" && /(?:^|\s)--delete(?:\s|$)/.test(normalized)) ||
    ((command === "curl" || command === "wget") &&
      /\|\s*(?:sudo\s+)?(?:sh|bash)(?:\s|$)/.test(normalized)) ||
    ((command === "chmod" || command === "chown") &&
      /(?:^|\s)-(?:[^ ]*R[^ ]*)\s+\/(?:\s|$)/.test(normalized));
  if (danger)
    return {
      risk: "danger",
      warning:
        "Высокий риск потери данных или остановки системы. Перепроверьте команду и пути перед Enter.",
    };
  if (elevated)
    return {
      risk: "caution",
      warning:
        "Команда запускается с повышенными правами и может изменить систему.",
    };
  if (baseRisk === "caution")
    return {
      risk: "caution",
      warning:
        "Команда может изменить систему или данные. Сначала проверьте параметры и пути.",
    };
  if (
    (command === "systemctl" &&
      /\bsystemctl\s+(?:start|stop|restart|reload|enable|disable|mask)\b/.test(
        normalized,
      )) ||
    (["apt", "apt-get", "dnf", "yum", "pacman"].includes(command) &&
      /\s(?:install|remove|purge|upgrade|full-upgrade|update|-S|-R|-Syu)(?:\s|$)/.test(
        normalized,
      ))
  )
    return {
      risk: "caution",
      warning:
        "Команда изменяет службы или установленные пакеты. Просмотрите список изменений перед подтверждением.",
    };
  return { risk: "known" };
}

export function getCommandHint(line: string): CommandHint | null {
  const { token, elevated } = commandToken(line);
  const entry = commands.get(token);
  if (!entry) return null;
  return {
    command: entry.name,
    summary: entry.summary,
    usage: entry.usage,
    example: entry.example,
    details: entry.details,
    ...riskFor(entry.name, line, elevated, entry.baseRisk),
  };
}
