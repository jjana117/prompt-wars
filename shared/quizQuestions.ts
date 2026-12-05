import type { QuizQuestion } from './quiz.ts'

export const QUIZ_QUESTIONS: readonly QuizQuestion[] = [
  {
    id: 'jetbrains-language',
    prompt: 'Which programming language was created by JetBrains?',
    choices: [
      { id: 'kotlin', label: 'Kotlin' },
      { id: 'swift', label: 'Swift' },
      { id: 'ruby', label: 'Ruby' },
      { id: 'dart', label: 'Dart' },
    ],
    correctChoiceId: 'kotlin',
  },
  {
    id: 'python-ide',
    prompt: 'Which JetBrains IDE is designed for Python?',
    choices: [
      { id: 'pycharm', label: 'PyCharm' },
      { id: 'goland', label: 'GoLand' },
      { id: 'datagrip', label: 'DataGrip' },
      { id: 'webstorm', label: 'WebStorm' },
    ],
    correctChoiceId: 'pycharm',
  },
  {
    id: 'database-tool',
    prompt: 'Which JetBrains tool is focused on databases?',
    choices: [
      { id: 'datagrip', label: 'DataGrip' },
      { id: 'teamcity', label: 'TeamCity' },
      { id: 'youtrack', label: 'YouTrack' },
      { id: 'qodana', label: 'Qodana' },
    ],
    correctChoiceId: 'datagrip',
  },
  {
    id: 'go-ide',
    prompt: 'Which JetBrains IDE is built for Go?',
    choices: [
      { id: 'goland', label: 'GoLand' },
      { id: 'rustrover', label: 'RustRover' },
      { id: 'rider', label: 'Rider' },
      { id: 'fleet', label: 'Fleet' },
    ],
    correctChoiceId: 'goland',
  },
  {
    id: 'ci-tool',
    prompt: 'Which JetBrains product supports CI/CD pipelines?',
    choices: [
      { id: 'teamcity', label: 'TeamCity' },
      { id: 'youtrack', label: 'YouTrack' },
      { id: 'dotmemory', label: 'dotMemory' },
      { id: 'datagrip', label: 'DataGrip' },
    ],
    correctChoiceId: 'teamcity',
  },
  {
    id: 'issue-tracker',
    prompt: 'Which JetBrains tool helps teams track issues?',
    choices: [
      { id: 'youtrack', label: 'YouTrack' },
      { id: 'webstorm', label: 'WebStorm' },
      { id: 'resharper', label: 'ReSharper' },
      { id: 'kotlin', label: 'Kotlin' },
    ],
    correctChoiceId: 'youtrack',
  },
  {
    id: 'code-quality',
    prompt: 'Which JetBrains product provides code quality checks?',
    choices: [
      { id: 'qodana', label: 'Qodana' },
      { id: 'teamcity', label: 'TeamCity' },
      { id: 'goland', label: 'GoLand' },
      { id: 'youtrack', label: 'YouTrack' },
    ],
    correctChoiceId: 'qodana',
  },
  {
    id: 'javascript-ide',
    prompt: 'Which JetBrains IDE is designed for JavaScript and TypeScript?',
    choices: [
      { id: 'webstorm', label: 'WebStorm' },
      { id: 'pycharm', label: 'PyCharm' },
      { id: 'clion', label: 'CLion' },
      { id: 'rider', label: 'Rider' },
    ],
    correctChoiceId: 'webstorm',
  },
  {
    id: 'dotnet-ide',
    prompt: 'Which JetBrains IDE is built for .NET and C# development?',
    choices: [
      { id: 'rider', label: 'Rider' },
      { id: 'goland', label: 'GoLand' },
      { id: 'webstorm', label: 'WebStorm' },
      { id: 'datagrip', label: 'DataGrip' },
    ],
    correctChoiceId: 'rider',
  },
  {
    id: 'cpp-ide',
    prompt: 'Which JetBrains IDE specializes in C and C++?',
    choices: [
      { id: 'clion', label: 'CLion' },
      { id: 'rubymine', label: 'RubyMine' },
      { id: 'pycharm', label: 'PyCharm' },
      { id: 'rustrover', label: 'RustRover' },
    ],
    correctChoiceId: 'clion',
  },
  {
    id: 'php-ide',
    prompt: 'Which JetBrains IDE is tailored for PHP development?',
    choices: [
      { id: 'phpstorm', label: 'PhpStorm' },
      { id: 'intellij-idea', label: 'IntelliJ IDEA' },
      { id: 'goland', label: 'GoLand' },
      { id: 'dataspell', label: 'DataSpell' },
    ],
    correctChoiceId: 'phpstorm',
  },
  {
    id: 'ruby-ide',
    prompt: 'Which JetBrains IDE is made for Ruby and Rails?',
    choices: [
      { id: 'rubymine', label: 'RubyMine' },
      { id: 'webstorm', label: 'WebStorm' },
      { id: 'rider', label: 'Rider' },
      { id: 'clion', label: 'CLion' },
    ],
    correctChoiceId: 'rubymine',
  },
  {
    id: 'rust-ide',
    prompt: 'Which JetBrains IDE is designed for Rust?',
    choices: [
      { id: 'rustrover', label: 'RustRover' },
      { id: 'goland', label: 'GoLand' },
      { id: 'pycharm', label: 'PyCharm' },
      { id: 'phpstorm', label: 'PhpStorm' },
    ],
    correctChoiceId: 'rustrover',
  },
  {
    id: 'data-science-ide',
    prompt: 'Which JetBrains IDE focuses on data science workflows?',
    choices: [
      { id: 'dataspell', label: 'DataSpell' },
      { id: 'datagrip', label: 'DataGrip' },
      { id: 'teamcity', label: 'TeamCity' },
      { id: 'youtrack', label: 'YouTrack' },
    ],
    correctChoiceId: 'dataspell',
  },
  {
    id: 'memory-profiler',
    prompt: 'Which JetBrains tool profiles memory usage in .NET apps?',
    choices: [
      { id: 'dotmemory', label: 'dotMemory' },
      { id: 'dottrace', label: 'dotTrace' },
      { id: 'qodana', label: 'Qodana' },
      { id: 'teamcity', label: 'TeamCity' },
    ],
    correctChoiceId: 'dotmemory',
  },
  {
    id: 'performance-profiler',
    prompt: 'Which JetBrains tool helps profile .NET application performance?',
    choices: [
      { id: 'dottrace', label: 'dotTrace' },
      { id: 'dotmemory', label: 'dotMemory' },
      { id: 'youtrack', label: 'YouTrack' },
      { id: 'datagrip', label: 'DataGrip' },
    ],
    correctChoiceId: 'dottrace',
  },
  {
    id: 'resharper-purpose',
    prompt: 'Which JetBrains tool adds productivity features to Visual Studio?',
    choices: [
      { id: 'resharper', label: 'ReSharper' },
      { id: 'rustrover', label: 'RustRover' },
      { id: 'qodana', label: 'Qodana' },
      { id: 'datagrip', label: 'DataGrip' },
    ],
    correctChoiceId: 'resharper',
  },
  {
    id: 'toolbox-purpose',
    prompt: 'What can the JetBrains Toolbox App help you manage?',
    choices: [
      { id: 'ide-installs', label: 'JetBrains IDE installations and updates' },
      { id: 'database-queries', label: 'Database queries' },
      { id: 'issue-boards', label: 'Team issue boards' },
      { id: 'cloud-servers', label: 'Cloud servers' },
    ],
    correctChoiceId: 'ide-installs',
  },
  {
    id: 'ktor-purpose',
    prompt: 'What is the Kotlin framework Ktor commonly used to build?',
    choices: [
      { id: 'servers-clients', label: 'Asynchronous servers and clients' },
      { id: 'mobile-games', label: 'Mobile games only' },
      { id: 'database-engines', label: 'Database engines' },
      { id: 'code-editors', label: 'Code editors' },
    ],
    correctChoiceId: 'servers-clients',
  },
  {
    id: 'compose-multiplatform-purpose',
    prompt: 'What does Compose Multiplatform help developers build?',
    choices: [
      { id: 'cross-platform-ui', label: 'User interfaces for multiple platforms' },
      { id: 'ci-pipelines', label: 'CI/CD pipelines' },
      { id: 'issue-trackers', label: 'Issue trackers' },
      { id: 'database-drivers', label: 'Database drivers' },
    ],
    correctChoiceId: 'cross-platform-ui',
  },
]