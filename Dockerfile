# ใช้ Node.js image เป็น base
FROM node:20-alpine

# ตั้ง timezone
ENV TZ=Asia/Bangkok

# tzdata + build tools สำหรับ better-sqlite3
RUN apk add --no-cache tzdata python3 make g++ && \
    cp /usr/share/zoneinfo/$TZ /etc/localtime && \
    echo $TZ > /etc/timezone

# กำหนด Working Directory
WORKDIR /app

# คัดลอกไฟล์ที่จำเป็น
COPY package.json yarn.lock ./

# ติดตั้ง dependencies
RUN yarn install --frozen-lockfile || yarn install

# ใช้ ARG เพื่อรับ NODE_ENV
ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}

# คัดลอกโค้ด
COPY . .

# เปิดพอร์ตภายใน container
EXPOSE 5002

CMD ["yarn", "start"]
