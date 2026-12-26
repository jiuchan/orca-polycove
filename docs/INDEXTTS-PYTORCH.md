# IndexTTS 2.5 PyTorch 本机接口

插件兼容两种本机服务：原有 MLX `/generate` 同步接口，以及本仓库提供的 PyTorch 异步适配器。适配器复用已经安装的 IndexTTS 2.5 和模型，不下载模型或安装依赖。

## Windows 启动

使用 IndexTTS 已有的 Python 虚拟环境运行，路径按实际安装位置替换：

```powershell
D:\AI\IndexTTS\.venv\Scripts\python.exe tools\indextts_http.py --root D:\AI\IndexTTS --device cpu
```

默认只监听 `127.0.0.1:7862`，`/health` 就绪不代表模型已经占用显存。每个任务单独加载模型，结束或取消后进程退出；同一时间只接受一个合成任务。CPU 速度较慢，首次合成可能需要数分钟。

GPU 模式用 `--device cuda:0`。未接入显存管家时，适配器要求至少 10000 MiB 空闲显存，否则拒绝启动模型，不会自行停止其他模型或清理 ComfyUI 缓存。

本机已有造物平台显存管家时，可以显式授权以下选项：

```powershell
python tools\indextts_http.py --root D:\AI\IndexTTS --device cuda:0 --manager-root <统一工作台目录> --allow-pause-9b
```

这会检查管家心跳、现有独占租约、ComfyUI 队列与 WeKnora 状态，经管家协议暂停 9B 后合成；取消时先停止本任务的推理进程再释放租约，9B 的恢复和 WeKnora 解冻由管家负责。**只有明确允许暂停 9B 时才启用。** 不启动 Docker，不停止其他 GPU 服务，不释放 ComfyUI 模型缓存。

## 插件配置

在 PolyCove 的「引擎 → IndexTTS 2.5 语音服务」启用 IndexTTS，地址设为 `http://127.0.0.1:7862`，PyTorch 模型标识可填 `IndexTTS-2.5`。

在自己的 `~/.orca/polycove/speakers-名称/` 中放入有权使用的参考 WAV：`ref_zh.wav`、`ref_en.wav`、`ref_es.wav`、`ref_ja.wav`。缺少指定语种时可回退到 `ref_en.wav`；PyTorch 适配器使用 WAV，不支持 MLX 的 NPZ 音色缓存。点击刷新音色包、选择目录、保存语音设置，然后点击原文或译文的朗读按钮。

长时间合成在后台进行，面板立即显示状态；“停止朗读”同时取消合成与播放。服务失败时会显示原因并回退系统语音。极短词和超过 450 字符的文本仍使用系统语音。

## 可选：按需启动轻量接口

在 `~/.orca/polycove/indextts-service.json` 保存本机配置（不要提交此文件）：

```json
{
  "python": "D:\\AI\\IndexTTS\\.venv\\Scripts\\python.exe",
  "launcher": "D:\\AI\\IndexTTS\\launch_indextts_http.py",
  "script": "D:\\AI\\IndexTTS\\indextts_http.py",
  "root": "D:\\AI\\IndexTTS",
  "port": 7862,
  "device": "cpu"
}
```

把 `tools/` 下两个对应脚本放到上面的路径。插件仅在配置的回环地址探测失败时调用本机启动器。启动器先探测已有服务，不重复启动；Windows 使用脱离调用方 Job 的后台进程，不弹出终端窗口。该接口空闲时不加载 PyTorch 或模型。

需要授权的管家模式时，配置额外增加 `manager_root` 和 `allow_pause_9b: true`，并将 `device` 改成 `cuda:0`。这是持久授权，每次未命中音频缓存的合成都可能借用 GPU 并暂时中断 9B 请求。

## 测试

```powershell
python -m unittest discover -s tools -p test_indextts_http.py -v
node --test runtime/indextts-async.test.mjs
```

测试不加载模型，覆盖异步接口、旧同步服务兼容、取消任务、工作进程先退出再释放租约、输出路径约束和音频下载。真实合成需另行在本机验收。
