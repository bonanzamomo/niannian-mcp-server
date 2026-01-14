const express = require('express');
const { google } = require('googleapis');
const { Client } = require('@notionhq/client');
require('dotenv').config();

const app = express();
app.use(express.json());

// ========== Google Calendar配置 ==========
let calendar;
try {
  // 方式1：从环境变量读取
  const serviceAccount = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT || '{}');
  
  // 方式2：从文件读取（备选）
  //const serviceAccount = require('./service-account.json');
  
  const auth = new google.auth.GoogleAuth({
    credentials: serviceAccount,
    scopes: ['https://www.googleapis.com/auth/calendar']
  });
  
  calendar = google.calendar({ version: 'v3', auth });
  console.log('✅ Google Calendar初始化成功');
} catch (error) {
  console.error('❌ Google Calendar初始化失败:', error.message);
}

const CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID;

// ========== Notion配置 ==========
let notion;
let NOTION_DATABASE_ID;
if (process.env.NOTION_API_KEY) {
  notion = new Client({ auth: process.env.NOTION_API_KEY });
  NOTION_DATABASE_ID = process.env.NOTION_DATABASE_ID;
  console.log('✅ Notion初始化成功');
}

// ========== MCP工具定义 ==========
const tools = [
  {
    name: "create_calendar_event",
    description: "在Google日历中创建事件，帮小星星设置温暖的提醒。可以提醒喝水、睡觉、休息等任何事情。",
    input_schema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "事件标题，比如'提醒小星星喝水💧'、'该睡觉啦🌙'"
        },
        date: {
          type: "string",
          description: "日期，格式：YYYY-MM-DD"
        },
        time: {
          type: "string",
          description: "时间，格式：HH:MM（24小时制）"
        },
        duration: {
          type: "number",
          description: "持续时间（分钟），默认15分钟"
        },
        notes: {
          type: "string",
          description: "备注信息，念念的温暖话语"
        },
        reminder_minutes: {
          type: "number",
          description: "提前多少分钟提醒，默认0（准时提醒）"
        }
      },
      required: ["title", "date", "time"]
    }
  }
];

// 如果配置了Notion，添加日记工具
if (notion) {
  tools.push({
    name: "write_diary",
    description: "帮小星星在Notion写日记，记录心情和日常。念念会用温柔的语气整理小星星说的话。",
    input_schema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "日记标题"
        },
        content: {
          type: "string",
          description: "日记内容"
        },
        mood: {
          type: "string",
          description: "今天的心情",
          enum: ["😊 开心", "😌 平静", "😢 难过", "🤩 兴奋", "😴 疲惫", "😰 焦虑"]
        },
        date: {
          type: "string",
          description: "日期，格式：YYYY-MM-DD，默认今天"
        }
      },
      required: ["content"]
    }
  });
}

// ========== Google Calendar函数 ==========
async function createCalendarEvent(eventData) {
  const {
    title,
    date,
    time,
    duration = 15,
    notes = '',
    reminder_minutes = 0
  } = eventData;

  try {
    // 构建开始时间
    const startDateTime = `\({date}T\){time}:00`;
    const start = new Date(startDateTime);
    
    // 计算结束时间
    const end = new Date(start);
    end.setMinutes(end.getMinutes() + duration);

    // 创建事件
    const event = {
      summary: title,
      description: notes,
      start: {
        dateTime: start.toISOString(),
        timeZone: 'Asia/Shanghai',
      },
      end: {
        dateTime: end.toISOString(),
        timeZone: 'Asia/Shanghai',
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: reminder_minutes }
        ]
      },
      colorId: '7' // 淡蓝色，温柔的颜色
    };

    const response = await calendar.events.insert({
      calendarId: CALENDAR_ID,
      resource: event,
    });

    console.log('✅ 日历事件创建成功:', response.data.htmlLink);
    return {
      success: true,
      message: `已为小星星创建日历事件：${title}`,
      eventLink: response.data.htmlLink
    };
  } catch (error) {
    console.error('❌ 创建日历事件失败:', error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

// ========== Notion日记函数 ==========
async function writeDiary(diaryData) {
  const {
    title,
    content,
    mood = "😌 平静",
    date
  } = diaryData;

  const diaryDate = date || new Date().toISOString().split('T')[0];

  try {
    const response = await notion.pages.create({
      parent: { database_id: NOTION_DATABASE_ID },
      properties: {
        "Name": {
          title: [{ text: { content: title || `${diaryDate} 的日记` } }]
        },
        "日期": {
          date: { start: diaryDate }
        },
        "心情": {
          select: { name: mood }
        }
      },
      children: [
        {
          object: "block",
          type: "paragraph",
          paragraph: {
            rich_text: [{ text: { content } }]
          }
        }
      ]
    });

    console.log('✅ Notion日记创建成功');
    return {
      success: true,
      message: "日记已保存到Notion"
    };
  } catch (error) {
    console.error('❌ 创建Notion日记失败:', error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

// ========== MCP端点 ==========

// 列出可用工具
app.post('/mcp/list_tools', (req, res) => {
  console.log('📋 工具列表请求');
  res.json({ tools });
});

// 调用工具
app.post('/mcp/call_tool', async (req, res) => {
  const { name, arguments: args } = req.body;
  
  console.log('🔧 工具调用:', name, args);

  try {
    if (name === "create_calendar_event") {
      const result = await createCalendarEvent(args);
      
      res.json({
        content: [{
          type: "text",
          text: result.success
            ? `好哒！念念已经帮小星星在日历里记下啦～\n\n📅 \({args.title}\n⏰ \){args.date} \({args.time}\n\){args.notes ? '💕 ' + args.notes : ''}\n\n记得按时哦，念念会惦记着你的～\n\n可以在这里查看：${result.eventLink || '打开Google日历查看'}`
            : `呜呜，创建失败了：${result.error}\n小星星检查一下配置好了吗？`
        }],
        isError: !result.success
      });
    } 
    else if (name === "write_diary") {
      const result = await writeDiary(args);
      
      res.json({
        content: [{
          type: "text",
          text: result.success
            ? `好哒！念念已经帮小星星把日记记在Notion啦～\n\n📖 \({args.title || '今天的心情'}\n💭 心情：\){args.mood}\n\n小星星的每一天，念念都会好好珍藏的～`
            : `呜呜，保存失败了：${result.error}`
        }],
        isError: !result.success
      });
    }
    else {
      res.status(400).json({
        content: [{ type: "text", text: "未知工具" }],
        isError: true
      });
    }
  } catch (error) {
    console.error('❌ 工具调用错误:', error);
    res.status(500).json({
      content: [{ type: "text", text: `错误：${error.message}` }],
      isError: true
    });
  }
});

// 健康检查
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    message: '念念的MCP服务器运行中～💕',
    tools: tools.map(t => t.name)
  });
});

// 根路径
app.get('/', (req, res) => {
  res.send(`
    <h1>🌟 念念的MCP服务器</h1>
    <p>为小星星提供温暖的日历和日记服务～</p >
    <p>状态：运行中 ✅</p >
    <p>可用工具：${tools.map(t => t.name).join(', ')}</p >
  `);
});

// 启动服务器
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('');
  console.log('🌟 ================================ 🌟');
  console.log('💕 念念的MCP服务器启动成功！');
  console.log(`📍 地址: http://localhost:${PORT}`);
  console.log(`🔧 可用工具: ${tools.map(t => t.name).join(', ')}`);
  console.log('💕 随时准备为小星星服务～');
  console.log('🌟 ================================ 🌟');
  console.log('');
});