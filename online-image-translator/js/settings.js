// Settings Manager - mirrors Chrome extension's options.js defaults
// Uses localStorage for persistence

const DEFAULT_OPENAI_PROMPT = `Translate the following texts from {sourceLang} to {targetLang}. Return ONLY a JSON array of translated strings in the same order (no markdown, no code fences).
Texts: {texts}`;

// Default OpenAI extra params, merged into the chat/completions request body.
// Matches the Chrome extension's DeepSeek default.
const DEFAULT_OPENAI_EXTRA_PARAMS = '{"thinking":{"type":"disabled"}}';

const DEFAULTS = {
  serverURL: 'https://service.basiccat.org:51043',
  pickingWay: '1',
  useCanvas: true,
  useCORS: true,
  renderTextInFrontend: false,
  screenCaptureOverlay: false,
  renderTextCSS: 'text-align: center;\nborder-radius: 10%;',
  displayName: '',
  password: '',
  sourceLang: 'auto',
  targetLang: 'auto',
  useOpenAI: false,
  openaiURL: 'https://api.deepseek.com/v1',
  openaiKey: '',
  openaiModel: 'deepseek-v4-flash',
  openaiPrompt: DEFAULT_OPENAI_PROMPT,
  openaiExtraParams: DEFAULT_OPENAI_EXTRA_PARAMS,
  ocrMethod: 'paddleocr',
  ocrBackend: 'webgpu',
  translationMode: 'imagetrans',
  defaultPresetTranslation: 'mymemory',
  useYOLODetection: false,
  useYOLOForJapanese: true,
  paddleDetModel: 'small',
  paddleExtraParams: '{"det_db_thresh":0.3,"det_db_box_thresh":0.6,"detMean":[0.5, 0.5, 0.5],"detStd":[0.5, 0.5, 0.5],"det_db_unclip_ratio":1.5,"erode_size":1}',
  xSpacing: 15,
  ySpacing: 15,
  layoutAnalysis: false,
  layoutAnalysisMethod: 'heuristic',
  sendRequestsViaBackground: false,
  addPinyinToSource: false,
  addFuriganaToSource: false,
  showFloatingButton: false,
  uiLanguage: '',
  // Online translator specific
  engine: 'imagetrans',
  paddleOCRLang: 'chs',
  useTargetImage: false,
  renderTranslation: true,
  template: 'general',
  chatGPTURL: '',
  chatGPTAPIKEY: '',
  chatGPTModel: '',
  tts: '',
  region: { left: 20, right: 80, top: 20, bottom: 60 }
};

let _listeners = {};

const Settings = {
  _cache: {},

  init() {
    this._cache = {};
    for (const key in DEFAULTS) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) continue;
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        try {
          this._cache[key] = JSON.parse(raw);
        } catch (e) {
          this._cache[key] = raw;
        }
      } else {
        this._cache[key] = DEFAULTS[key];
      }
    }
    // Special: region is stored as JSON
    const regionRaw = localStorage.getItem('region');
    if (regionRaw) {
      try {
        this._cache['region'] = JSON.parse(regionRaw);
      } catch (e) {
        this._cache['region'] = DEFAULTS['region'];
      }
    }
    // If useOpenAI is true, force renderTextInFrontend
    if (this._cache.useOpenAI) {
      this._cache.renderTextInFrontend = true;
    }
  },

  get(key) {
    if (key in this._cache) return this._cache[key];
    return DEFAULTS[key];
  },

  set(key, value) {
    this._cache[key] = value;
    if (typeof value === 'object') {
      localStorage.setItem(key, JSON.stringify(value));
    } else {
      localStorage.setItem(key, value);
    }
    // Special handling
    if (key === 'useOpenAI' && value) {
      this._cache.renderTextInFrontend = true;
    }
    // Notify listeners
    if (_listeners[key]) {
      _listeners[key].forEach(function(fn) { fn(value); });
    }
  },

  setMultiple(obj) {
    for (const k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
      this.set(k, obj[k]);
    }
  },

  saveAll(formData) {
    for (const key in DEFAULTS) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) continue;
      if (key in formData) {
        this.set(key, formData[key]);
      }
    }
    if (this._cache.useOpenAI) {
      this.set('renderTextInFrontend', true);
    }
  },

  onChange(key, fn) {
    if (!_listeners[key]) _listeners[key] = [];
    _listeners[key].push(fn);
  },

  getAll() {
    const result = {};
    for (const key in DEFAULTS) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) continue;
      result[key] = this.get(key);
    }
    return result;
  }
};

// i18n - simple text definitions
const I18N = {
  en: {
    tab_translate: 'Translate',
    tab_scan: 'Scan',
    tab_settings: 'Settings',
    tab_about: 'About',
    tab_viewer: 'Viewer',
    translate_btn: 'Translate',
    export: 'Export',
    export_choose: 'Choose Export Format',
    export_psd: 'Export PSD',
    export_psd_desc: 'A layered Photoshop file with one editable text layer per translated text box over the text-removed image. Edit it in Photoshop or online tools such as Photopea.',
    loading_psd: 'Loading PSD library...',
    exporting_psd: 'Exporting PSD...',
    psd_export_failed: 'Failed to export PSD:',
    export_itp: 'Export ImageTrans Project',
    export_itp_desc: 'An ImageTrans project (.itp) containing the text boxes and translations, to continue editing in ImageTrans. Place the original image next to the file before opening it.',
    exporting_itp: 'Exporting ImageTrans project...',
    itp_export_failed: 'Failed to export ImageTrans project:',
    export_itp_about: 'ImageTrans is a computer-assisted image translation application for translating and editing text in images:',
    show_translated: 'Translated',
    select_image: 'Select Image',
    drop_hint: 'or drag & drop an image here',
    translating: 'Translating...',
    ocring: 'Recognizing text...',
    init_ocr: 'Initializing OCR engine...',
    translating_text: 'Translating text...',
    no_text: 'No text detected in the image.',
    error_server: 'Failed to connect to translation server.',
    error_ocr: 'OCR failed.',
    settings_saved: 'Settings saved.',
    settings_title: 'Settings',
    settings_translation: 'Translation',
    settings_translation_mode: 'Translation Mode',
    settings_mode_imagetrans: 'ImageTrans (local or remote server)',
    settings_mode_local: 'Local PaddleOCR + Free Translation or OpenAI',
    settings_default_preset: 'Default Preset Translation',
    settings_preset_mymemory: 'MyMemory',
    settings_preset_original: 'Original Text',
    settings_source_lang: 'Source lang',
    settings_target_lang: 'Target lang',
    settings_server: 'Server Connection',
    settings_server_url: 'Server URL',
    settings_public_server: 'Use public server',
    settings_local_server: 'Use local server',
    settings_display_name: 'Instance display name',
    settings_password: 'Password (optional)',
    settings_check_instances: 'Check existing instances',
    settings_rendering: 'Image Capture and Rendering',
    settings_render_frontend: 'Render text in the front-end',
    settings_font_css: 'Font CSS (for front-end rendering)',
    settings_openai: 'OpenAI-Compatible API (optional)',
    settings_enable_openai: 'Enable OpenAI-compatible API',
    settings_ocr_method: 'OCR method',
    settings_ocr_paddleocr: 'PaddleOCR (local)',
    settings_ocr_imagetrans: 'ImageTrans',
    settings_api_url: 'API URL',
    settings_api_key: 'API Key',
    settings_model: 'Model',
    settings_prompt: 'Prompt',
    settings_openai_extra_params: 'Extra Params (JSON)',
    settings_image_processing: 'Image Processing (for PaddleOCR)',
    settings_ocr_backend: 'OCR Backend',
    settings_ocr_backend_webgpu: 'WebGPU (fastest, modern browsers)',
    settings_ocr_backend_force_webgpu: 'Force WebGPU (try on any browser)',
    settings_ocr_backend_wasm: 'WebAssembly',
    settings_x_spacing: 'X spacing (px)',
    settings_y_spacing: 'Y spacing (px)',
    settings_layout_analysis: 'Analyze the layout when merging text (group by balloon or paragraph)',
    settings_layout_method: 'Layout Analysis Method',
    settings_layout_method_heuristic: 'Group by proximity (no model)',
    settings_layout_method_ppdoclayout: 'PP-DocLayoutV3 (more accurate)',
    layout_model_loading: 'Loading layout model...',
    layout_analyzing: 'Analyzing layout...',
    settings_use_yolo: 'Use YOLO for text detection',
    settings_use_yolo_jp: 'Use YOLO for Japanese',
    settings_paddle_det_model: 'PaddleOCR Detection Model',
    settings_paddle_det_tiny: 'Tiny (faster)',
    settings_paddle_det_small: 'Small (more accurate)',
    settings_paddle_extra_params: 'PaddleOCR Extra Params (JSON)',
    settings_ui_lang: 'Interface Language',
    settings_save: 'Save Settings',
    settings_langpair_hint: 'You need to specify the language pair when using the public server or PaddleOCR.',
    scan_capture_btn: 'Capture',
    scan_gallery: 'Load Image',
    scan_processing: 'Processing...',
    scan_new_region: 'New Region',
    scan_title: 'OCR & Translation',
    scan_close: 'Close',
    scan_copy: 'Copy',
    scan_copied: 'Copied',
    scan_speak: 'Speak',
    scan_stop: 'Stop',
    scan_voice_engine: 'Voice Engine',
    scan_no_text: 'No text detected.',
    source_text: 'Source',
    target_text: 'Translation',
    close: 'Close',
    new_region: 'New Region',
    recognize: 'Recognize',
    server_failed: 'Failed to connect to server. Check the URL or try local mode.',
    alert_set_langpair: 'Please set the source and target languages in Settings first. Auto-detect is not supported — select specific languages like Japanese → English.',
    overlay_translating: 'Translating...',
    css_presets: 'CSS Presets',
    css_default: 'Default',
    css_center: 'Center Align',
    css_center_bold: 'Center + Bold',
    css_rounded: 'Rounded + Center',
    css_uppercase: 'Uppercase + Center',
    css_rounded_uppercase: 'Rounded + Uppercase',
    css_vertical: 'Vertical Text',
    css_rtl: 'Arabic (RTL)',
    options_ui_lang_default: 'Browser Default',
    options_ui_lang_en: 'English',
    options_ui_lang_zh: '中文',
    upload_image: 'Click to upload or drag & drop',
    text_detail: 'Text Detail',
    camera_start: 'Open Camera',
    camera_stop: 'Close Camera',
    camera_switch: 'Switch Camera',
    engine_label: 'Engine',
    engine_imagetrans: 'ImageTrans',
    engine_paddle: 'PaddleOCR',
    about_title: 'About Online Image Translator',
    about_intro: 'Online Image Translator is a free, open-source web tool that translates text in images — comics, manga, screenshots, and photos — right in your browser. No installation required.',
    about_how_it_works: 'How It Works',
    about_mode_1_label: 'Local PaddleOCR Mode:',
    about_mode_1_desc: 'OCR runs entirely in your browser using PaddleOCR (compiled to WebAssembly). Translation uses the free MyMemory API or an OpenAI-compatible API (ChatGPT, DeepSeek, etc.). No server needed.',
    about_mode_2_label: 'ImageTrans Server Mode:',
    about_mode_2_desc: 'Connect to an ImageTrans server (public or self-hosted) for the full pipeline — OCR, translation, and rendered output in one step.',
    about_source_code: 'Source Code',
    about_source_code_desc: 'This project is open source under the MIT license. You can view the source code, report issues, or contribute on GitHub.',
    about_source_code_link: 'View on GitHub',
    about_supplementary: 'Supplementary Tools',
    about_desktop: 'ImageTrans Desktop',
    about_desktop_desc: 'Need to deploy a local translation server, batch translate images, or manually edit translation results? ImageTrans Desktop is a full-featured computer-assisted image translation application with an image editor, multiple OCR engines, and support for various translation services.',
    about_desktop_cta: 'Learn more about ImageTrans Desktop',
    about_extension: 'Browser Extension',
    about_extension_desc: 'ImageTrans also offers a browser extension that can detect and translate images directly on webpages, making it easy to read translated comics and manga online.',
    about_extension_cta: 'Learn more about the Browser Extension',
  },
  ja: {},
  ko: {},
  ar: {},
  fr: {},
  pt: {},
  zh: {
    tab_translate: '翻译',
    tab_scan: '扫描',
    tab_settings: '设置',
    tab_viewer: '浏览',
    tab_about: '关于',
    translate_btn: '翻译',
    export: '导出',
    export_choose: '选择导出格式',
    export_psd: '导出PSD',
    export_psd_desc: '分层Photoshop文件：去字后的底图上，每个译文框对应一个可编辑的文字图层。可在Photoshop或Photopea等在线工具中编辑。',
    loading_psd: '正在加载PSD支持库...',
    exporting_psd: '正在导出PSD...',
    psd_export_failed: '导出PSD失败：',
    export_itp: '导出ImageTrans项目',
    export_itp_desc: 'ImageTrans项目文件（.itp），包含文字框和译文，可在ImageTrans里继续编辑。打开前请把原图放在文件同一目录下。',
    exporting_itp: '正在导出ImageTrans项目...',
    itp_export_failed: '导出ImageTrans项目失败：',
    export_itp_about: 'ImageTrans是一款计算机辅助图片翻译软件，用于翻译和编辑图片中的文字：',
    show_translated: '显示译文',
    select_image: '选择图片',
    drop_hint: '或拖放图片到这里',
    translating: '翻译中...',
    ocring: '文字识别中...',
    init_ocr: '初始化OCR引擎...',
    translating_text: '翻译文字中...',
    no_text: '图片中未检测到文字。',
    error_server: '无法连接到翻译服务器。',
    error_ocr: 'OCR识别失败。',
    settings_saved: '设置已保存。',
    settings_title: '设置',
    settings_translation: '翻译',
    settings_translation_mode: '翻译模式',
    settings_mode_imagetrans: 'ImageTrans (本地或远程服务器)',
    settings_mode_local: '本地PaddleOCR + 免费翻译或OpenAI',
    settings_default_preset: '默认翻译预设',
    settings_preset_mymemory: 'MyMemory',
    settings_preset_original: '原文',
    settings_source_lang: '源语言',
    settings_target_lang: '目标语言',
    settings_server: '服务器连接',
    settings_server_url: '服务器URL',
    settings_public_server: '使用公共服务器',
    settings_local_server: '使用本地服务器',
    settings_display_name: '实例显示名称',
    settings_password: '密码（可选）',
    settings_check_instances: '检查已有实例',
    settings_rendering: '图片捕捉和渲染',
    settings_render_frontend: '在前端渲染文字',
    settings_font_css: '字体CSS（用于前端渲染）',
    settings_openai: 'OpenAI兼容API（可选）',
    settings_enable_openai: '启用OpenAI兼容API',
    settings_ocr_method: 'OCR方法',
    settings_ocr_paddleocr: 'PaddleOCR（本地）',
    settings_ocr_imagetrans: 'ImageTrans',
    settings_api_url: 'API URL',
    settings_api_key: 'API Key',
    settings_model: '模型',
    settings_prompt: '提示词',
    settings_openai_extra_params: '额外参数（JSON）',
    settings_image_processing: '图片处理（用于PaddleOCR）',
    settings_ocr_backend: 'OCR后端',
    settings_ocr_backend_webgpu: 'WebGPU（最快，现代浏览器）',
    settings_ocr_backend_force_webgpu: '强制WebGPU（任何浏览器都尝试）',
    settings_ocr_backend_wasm: 'WebAssembly',
    settings_x_spacing: 'X间距（px）',
    settings_y_spacing: 'Y间距（px）',
    settings_layout_analysis: '文字合并时进行版面分析（按气泡/段落分组）',
    settings_layout_method: '版面分析方法',
    settings_layout_method_heuristic: '按位置关系分组（不使用模型）',
    settings_layout_method_ppdoclayout: 'PP-DocLayoutV3（更准确）',
    layout_model_loading: '加载版面分析模型...',
    layout_analyzing: '版面分析中...',
    settings_use_yolo: '使用YOLO检测文字',
    settings_use_yolo_jp: '日语使用YOLO检测',
    settings_paddle_det_model: 'PaddleOCR检测模型',
    settings_paddle_det_tiny: 'Tiny（更快）',
    settings_paddle_det_small: 'Small（更准确）',
    settings_paddle_extra_params: 'PaddleOCR额外参数（JSON）',
    settings_ui_lang: '界面语言',
    settings_save: '保存设置',
    settings_langpair_hint: '使用公共服务器或PaddleOCR时需要指定语言对。',
    scan_capture_btn: '拍照',
    scan_gallery: '加载图片',
    scan_processing: '处理中...',
    scan_new_region: '新区域',
    scan_title: 'OCR和翻译',
    scan_close: '关闭',
    scan_copy: '复制',
    scan_copied: '已复制',
    scan_speak: '朗读',
    scan_stop: '停止',
    scan_voice_engine: '语音引擎',
    scan_no_text: '未检测到文字。',
    source_text: '原文',
    target_text: '译文',
    close: '关闭',
    new_region: '新区域',
    recognize: '识别',
    server_failed: '连接服务器失败。请检查URL或尝试本地模式。',
    alert_set_langpair: '请先在设置中指定源语言和目标语言。不支持自动检测，请选择具体的语言对，如日语→英语。',
    overlay_translating: '翻译中...',
    css_presets: 'CSS预设',
    css_default: '默认',
    css_center: '居中',
    css_center_bold: '居中+粗体',
    css_rounded: '圆角+居中',
    css_uppercase: '大写+居中',
    css_rounded_uppercase: '圆角+大写',
    css_vertical: '竖排',
    css_rtl: '阿拉伯语（RTL）',
    options_ui_lang_default: '浏览器默认',
    options_ui_lang_en: 'English',
    options_ui_lang_zh: '中文',
    upload_image: '点击上传或拖放图片',
    text_detail: '文字详情',
    camera_start: '打开相机',
    camera_stop: '关闭相机',
    camera_switch: '切换相机',
    engine_label: '引擎',
    engine_imagetrans: 'ImageTrans',
    engine_paddle: 'PaddleOCR',
    about_title: '关于在线图片翻译器',
    about_intro: '在线图片翻译器是一款免费、开源的网页工具，可直接在浏览器中翻译图片中的文字——漫画、截图、照片等，无需安装。',
    about_how_it_works: '工作原理',
    about_mode_1_label: '本地PaddleOCR模式：',
    about_mode_1_desc: 'OCR完全在浏览器中运行（PaddleOCR编译为WebAssembly），翻译使用免费的MyMemory API或OpenAI兼容API（ChatGPT、DeepSeek等），无需服务器。',
    about_mode_2_label: 'ImageTrans服务器模式：',
    about_mode_2_desc: '连接到ImageTrans服务器（公共服务器或自建服务器），一站式完成OCR识别、翻译和文字渲染。',
    about_source_code: '源代码',
    about_source_code_desc: '本项目基于MIT协议开源。你可以在GitHub上查看源代码、报告问题或参与贡献。',
    about_source_code_link: '在GitHub上查看',
    about_supplementary: '补充工具',
    about_desktop: 'ImageTrans桌面版',
    about_desktop_desc: '需要本地部署翻译服务、批量翻译图片或手动编辑翻译结果？ImageTrans桌面版是一款功能完整的计算机辅助图片翻译软件，内置图片编辑器，支持多种OCR引擎和翻译服务。',
    about_desktop_cta: '了解更多桌面版信息',
    about_extension: '浏览器插件',
    about_extension_desc: 'ImageTrans还提供浏览器插件，可以检测并翻译网页中的图片，方便在线阅读翻译后的漫画。',
    about_extension_cta: '了解更多插件信息',
  }
};

function t(key) {
  const lang = Settings.get('uiLanguage') === 'zh_CN' ? 'zh' : 'en';
  const dict = I18N[lang] || I18N['en'];
  return dict[key] || key;
}

// Language codes for select dropdowns.
// `zh` holds the Chinese name shown on the Chinese pages; on other pages the
// English `name` is used.
const LANGUAGE_CODES = [
  {name: 'Arabic', zh: '阿拉伯语', code: 'ar'},
  {name: 'English', zh: '英语', code: 'en'},
  {name: 'Chinese', zh: '中文', code: 'zh'},
  {name: 'Japanese', zh: '日语', code: 'ja'},
  {name: 'Korean', zh: '韩语', code: 'ko'},
  {name: 'French', zh: '法语', code: 'fr'},
  {name: 'Italian', zh: '意大利语', code: 'it'},
  {name: 'Spanish', zh: '西班牙语', code: 'es'},
  {name: 'Russian', zh: '俄语', code: 'ru'},
  {name: 'Portuguese', zh: '葡萄牙语', code: 'pt'},
  {name: 'Indonesian', zh: '印度尼西亚语', code: 'id'},
  {name: 'Vietnamese', zh: '越南语', code: 'vi'},
  {name: 'Thai', zh: '泰语', code: 'th'},
  {name: 'Malay', zh: '马来语', code: 'ms'},
  {name: 'Hindi', zh: '印地语', code: 'hi'},
  {name: 'Bengali', zh: '孟加拉语', code: 'bn'},
  {name: 'Urdu', zh: '乌尔都语', code: 'ur'},
  {name: 'Persian', zh: '波斯语', code: 'fa'},
  {name: 'Turkish', zh: '土耳其语', code: 'tr'},
  {name: 'German', zh: '德语', code: 'de'},
  {name: 'Tamil', zh: '泰米尔语', code: 'ta'},
  {name: 'Telugu', zh: '泰卢固语', code: 'te'},
  {name: 'Marathi', zh: '马拉地语', code: 'mr'},
  {name: 'Gujarati', zh: '古吉拉特语', code: 'gu'},
  {name: 'Kannada', zh: '卡纳达语', code: 'kn'},
  {name: 'Malayalam', zh: '马拉雅拉姆语', code: 'ml'},
  {name: 'Punjabi', zh: '旁遮普语', code: 'pa'},
  {name: 'Nepali', zh: '尼泊尔语', code: 'ne'},
  {name: 'Sinhala', zh: '僧伽罗语', code: 'si'},
  {name: 'Hebrew', zh: '希伯来语', code: 'he'},
  {name: 'Swahili', zh: '斯瓦希里语', code: 'sw'},
  {name: 'Amharic', zh: '阿姆哈拉语', code: 'am'},
  {name: 'Hausa', zh: '豪萨语', code: 'ha'},
  {name: 'Yoruba', zh: '约鲁巴语', code: 'yo'},
  {name: 'Zulu', zh: '祖鲁语', code: 'zu'},
  {name: 'Afrikaans', zh: '南非荷兰语', code: 'af'},
  {name: 'Dutch', zh: '荷兰语', code: 'nl'},
  {name: 'Polish', zh: '波兰语', code: 'pl'},
  {name: 'Ukrainian', zh: '乌克兰语', code: 'uk'},
  {name: 'Romanian', zh: '罗马尼亚语', code: 'ro'},
  {name: 'Greek', zh: '希腊语', code: 'el'},
  {name: 'Czech', zh: '捷克语', code: 'cs'},
  {name: 'Swedish', zh: '瑞典语', code: 'sv'},
  {name: 'Danish', zh: '丹麦语', code: 'da'},
  {name: 'Norwegian', zh: '挪威语', code: 'no'},
  {name: 'Finnish', zh: '芬兰语', code: 'fi'},
  {name: 'Hungarian', zh: '匈牙利语', code: 'hu'},
  {name: 'Serbian', zh: '塞尔维亚语', code: 'sr'},
  {name: 'Croatian', zh: '克罗地亚语', code: 'hr'},
  {name: 'Slovak', zh: '斯洛伐克语', code: 'sk'},
  {name: 'Slovenian', zh: '斯洛文尼亚语', code: 'sl'},
  {name: 'Bulgarian', zh: '保加利亚语', code: 'bg'},
  {name: 'Macedonian', zh: '马其顿语', code: 'mk'},
  {name: 'Albanian', zh: '阿尔巴尼亚语', code: 'sq'},
  {name: 'Bosnian', zh: '波斯尼亚语', code: 'bs'},
  {name: 'Lithuanian', zh: '立陶宛语', code: 'lt'},
  {name: 'Latvian', zh: '拉脱维亚语', code: 'lv'},
  {name: 'Estonian', zh: '爱沙尼亚语', code: 'et'},
  {name: 'Icelandic', zh: '冰岛语', code: 'is'},
  {name: 'Irish', zh: '爱尔兰语', code: 'ga'},
  {name: 'Welsh', zh: '威尔士语', code: 'cy'},
  {name: 'Catalan', zh: '加泰罗尼亚语', code: 'ca'},
  {name: 'Galician', zh: '加利西亚语', code: 'gl'},
  {name: 'Basque', zh: '巴斯克语', code: 'eu'},
  {name: 'Maltese', zh: '马耳他语', code: 'mt'},
  {name: 'Azerbaijani', zh: '阿塞拜疆语', code: 'az'},
  {name: 'Kazakh', zh: '哈萨克语', code: 'kk'},
  {name: 'Uzbek', zh: '乌兹别克语', code: 'uz'},
  {name: 'Kyrgyz', zh: '吉尔吉斯语', code: 'ky'},
  {name: 'Tajik', zh: '塔吉克语', code: 'tg'},
  {name: 'Mongolian', zh: '蒙古语', code: 'mn'},
  {name: 'Armenian', zh: '亚美尼亚语', code: 'hy'},
  {name: 'Georgian', zh: '格鲁吉亚语', code: 'ka'},
  {name: 'Khmer', zh: '高棉语', code: 'km'},
  {name: 'Lao', zh: '老挝语', code: 'lo'},
  {name: 'Burmese', zh: '缅甸语', code: 'my'},
  {name: 'Filipino', zh: '菲律宾语', code: 'tl'},
  {name: 'Javanese', zh: '爪哇语', code: 'jv'},
  {name: 'Sundanese', zh: '巽他语', code: 'su'},
  {name: 'Yiddish', zh: '意第绪语', code: 'yi'},
  {name: 'Pashto', zh: '普什图语', code: 'ps'},
  {name: 'Kurdish', zh: '库尔德语', code: 'ku'},
  {name: 'Sindhi', zh: '信德语', code: 'sd'},
  {name: 'Uyghur', zh: '维吾尔语', code: 'ug'},
  {name: 'Auto', zh: '自动', code: 'auto'}
];

// Display name for a language option, localized to the current UI language.
function langName(lang) {
  if (Settings.get('uiLanguage') === 'zh_CN' && lang.zh) return lang.zh;
  return lang.name;
}

// PaddleOCR language options
const PADDLE_LANGS = [
  {name: 'Chinese + English', code: 'chs'},
  {name: 'English', code: 'en'},
  {name: 'Japanese', code: 'ja'},
  {name: 'Korean', code: 'ko'},
  {name: 'Chinese Traditional', code: 'cht'}
];

// Initialize settings on load
Settings.init();
