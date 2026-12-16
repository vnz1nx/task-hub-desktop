# TaskHub Desktop

![Preview de task-hub-desktop](./docs/preview.png)

| Calendário Integrado & Google Agenda | Gestão por Projetos e Notas |
| :---: | :---: |
| ![Calendário Integrado & Google Agenda](./docs/preview-2.png) | ![Gestão por Projetos e Notas](./docs/preview-3.png) |


Organizador pessoal desktop **offline-first** de tarefas, projetos, notas e calendário com sincronização Google e integração com o app Android (`task-hub-mobile`).

## O que é

O **TaskHub Desktop** é uma aplicação multiplataforma (Linux e Windows) feita em **Electron + React + TypeScript**, projetada para ser rápida, leve em consumo de RAM e totalmente funcional sem internet, mantendo sincronização opcional com **Google Tarefas**, **Google Agenda** e **TaskHub Mobile**.

## Qual necessidade atende

Gerenciadores de tarefas baseados apenas em nuvem travam quando a internet oscila, consomem memória excessiva no navegador e costumam separar tarefas, calendário e anotações de projeto em ferramentas diferentes. O **TaskHub Desktop** nasceu para centralizar rotina pessoal, estudos e projetos em um app desktop leve (com aceleração de GPU desativada e limite de heap V8 para reduzir o gasto de RAM), mantendo seus dados locais seguros e sincronizáveis sob demanda.

## O que oferece

- **Gestão completa de tarefas e subtarefas:** criação rápida (`QuickAddTask`), prioridades, datas/horários, recorrência, favoritos, adiamento (*snooze*) e painel detalhado (`TaskDetailPanel`).
- **Projetos e notas vinculadas (`ProjectNotesView`):** organize tarefas por projeto com cor, prazo, status e notas dedicadas.
- **Calendário integrado (`CalendarView`):** visualização por datas para planejar entregas e compromissos.
- **Lembretes em segundo plano (`electron/scheduler.ts`):** bandeja do sistema (*Tray*), inicialização opcional com o login (`--autostart`) e notificações locais.
- **Sincronização Google (`electron/googleSync.ts`):** integração via OAuth 2.0 com **Google Tasks** e **Google Calendar**, protegendo credenciais com `safeStorage` do sistema operacional.
- **Sincronização com Android (`electron/mobileSync.ts`):** envio e recebimento de snapshots entre o desktop e o app `task-hub-mobile`.
- **Controle local (`electron/localControl.ts`):** endpoint local para integração com ferramentas do ecossistema (como o Null-Dot).

## Como usar

### Requisitos
- **Node.js 20+** e **npm**
- **Linux** (Ubuntu/Debian) ou **Windows 10/11**

### Instalação e execução
```bash
# 1. Clonar o repositório
git clone https://github.com/vnz1nx/task-hub-desktop.git
cd task-hub-desktop

# 2. Instalar dependências
npm install

# 3. Rodar em modo desenvolvimento
npm run dev

# Ou compilar e iniciar o app Electron
npm start
```

### Gerar instaladores
```bash
# Verificação de tipos TypeScript
npm run typecheck

# Pacotes Linux (.deb e .AppImage)
npm run dist:linux

# Instalador Windows (NSIS .exe)
npm run dist:win
```

### Stack principal
- **Desktop:** Electron, electron-builder, esbuild
- **Interface:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons

## Decisões Técnicas & Aprendizados

- **Redução agressiva de consumo de RAM no Electron (`electron/main.ts`):** como a interface é 2D (listas, projetos e calendário), desativar aceleração de GPU (`app.disableHardwareAcceleration()`), limitar o heap V8 (`--max-old-space-size=160`) e restringir processos ociosos elimina ~140 MB do `gpu-process` sem perda visual.
- **Armazenamento local offline-first + credenciais protegidas (`safeStorage`):** dados funcionam 100% sem internet e tokens OAuth 2.0 do Google ficam cifrados pelo cofre nativo do sistema operacional.
- **Ponte local desktop ↔ Android (`mobileSync.ts`):** trocar snapshots JSON diretamente evita manter servidor pago de sincronização e mantém total privacidade dos dados do usuário.

---

## Propriedade Intelectual e Direitos Autorais

**Copyright © 2026 Marcos Vinicius Goncalves Piedade (vnz1nxz). Todos os direitos reservados.**

Todo o código-fonte, arquitetura, design, interface e ativos originais deste projeto são de propriedade intelectual exclusiva de **Marcos Vinicius Goncalves Piedade (vnz1nxz)**. É proibida a cópia, redistribuição, modificação ou uso comercial/não comercial por terceiros sem autorização prévia e por escrito do titular. Consulte o arquivo [LICENSE](./LICENSE) para os termos completos.
