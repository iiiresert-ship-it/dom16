const PROJECT = [
  { path: "backend/src/constants/validation.ts", content: `export const LOGIN_PATTERN = /^[a-z0-9]+$/;
export const FULL_NAME_PATTERN = /^[А-ЯЁа-яё]+(?: +[А-ЯЁа-яё]+)*$/;
export const PHONE_PATTERN = /^8\\(\\d{3}\\)\\d{3}-\\d{2}-\\d{2}$/;
export const EMAIL_PATTERN = /^[^\\s@]+@[^\\s@]+\\.[a-zA-Z]{2,}$/;

export const LOGIN_MESSAGE = "Логин должен содержать не менее 6 символов: только латиницу и цифры";
export const FULL_NAME_MESSAGE = "ФИО должно содержать только кириллицу и пробелы";
export const PHONE_MESSAGE = "Телефон должен быть в формате 8(XXX)XXX-XX-XX";
export const EMAIL_MESSAGE = "Адрес электронной почты должен выглядеть как name@example.com";
` },
  { path: "backend/src/models/order.ts", content: `import mongoose from "mongoose";

import type { IOrder } from "../types/order";

const orderSchema = new mongoose.Schema<IOrder>(
  {
    userId: {
      type: mongoose.Types.ObjectId,
      required: true,
      ref: "User",
    },
    room: {
      type: String,
      required: true,
      enum: ["Аудитория", "Коворкинг", "Кинозал"],
    },
    startDate: {
      type: Date,
      required: true,
    },
    payment: {
      type: String,
      required: true,
      enum: ["При очном посещении", "Перевод по системе СБП"],
    },
    status: {
      type: String,
      required: true,
      enum: ["Новая", "Мероприятие назначено", "Завершено"],
      default: "Новая",
    },
    review: {
      type: String,
    },
  },
  { timestamps: true },
);

export const Order = mongoose.model<IOrder>("Order", orderSchema);
` },
  { path: "backend/src/models/user.ts", content: `import mongoose from "mongoose";

import {
  EMAIL_MESSAGE,
  EMAIL_PATTERN,
  FULL_NAME_MESSAGE,
  FULL_NAME_PATTERN,
  LOGIN_MESSAGE,
  LOGIN_PATTERN,
  PHONE_MESSAGE,
  PHONE_PATTERN,
} from "../constants/validation";

import type { IUser } from "../types/user";

const userSchema = new mongoose.Schema<IUser>(
  {
    login: {
      type: "String",
      required: true,
      unique: true,
      minlength: 6,
      match: [LOGIN_PATTERN, LOGIN_MESSAGE],
    },
    password: {
      type: "String",
      required: true,
      minlength: 8,
    },
    fullName: {
      type: "String",
      required: true,
      match: [FULL_NAME_PATTERN, FULL_NAME_MESSAGE],
    },
    phone: {
      type: "String",
      required: true,
      match: [PHONE_PATTERN, PHONE_MESSAGE],
    },
    email: {
      type: "String",
      required: true,
      unique: true,
      match: [EMAIL_PATTERN, EMAIL_MESSAGE],
    },
  },
  { timestamps: true },
);

export const User = mongoose.model<IUser>("User", userSchema);
` },
  { path: "backend/src/routes/orders.ts", content: `import { Order } from "../models/order";
import { ADMIN_STATUSES, type IOrderInput, type IOrderReviewInput, type IOrderStatusInput } from "../types/order";

import type { TApiHandler, TApiInstance, TApiPlugin, TApiReply, TApiRequest } from "../types/api";

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function getOrders(): ReturnType<TApiHandler> {
  return await Order.find();
}

async function createOrder(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  try {
    const order = await Order.create(request.body);

    return reply.code(201).send(order);
  } catch (error) {
    return reply.code(400).send({ error: getErrorMessage(error) });
  }
}

async function updateOrder(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  const { status } = (request.body ?? {}) as Partial<IOrderStatusInput>;

  if (typeof status !== "string" || !ADMIN_STATUSES.includes(status)) {
    return reply.code(400).send({ error: "Можно только назначить мероприятие или завершить его" });
  }

  const order = await Order.findOneAndUpdate({ _id: request.params.id }, { $set: { status } }, { new: true });

  if (!order) {
    return reply.code(404).send({ error: "Заявка не найдена" });
  }

  return order;
}

async function addReview(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  const { review } = (request.body ?? {}) as Partial<IOrderReviewInput>;

  if (typeof review !== "string") {
    return reply.code(400).send({ error: "Нужен текст отзыва" });
  }

  const order = await Order.findById(request.params.id);

  if (!order) {
    return reply.code(404).send({ error: "Заявка не найдена" });
  }

  if (order.status !== "Завершено" || order.review) {
    return reply.code(400).send({ error: "Отзыв можно оставить только на завершённую заявку" });
  }

  return await Order.findOneAndUpdate({ _id: request.params.id }, { $set: { review } }, { new: true });
}

async function orderRoutes(app: TApiInstance): ReturnType<TApiPlugin> {
  app.get("/orders", getOrders);
  app.post("/orders", createOrder);
  app.patch("/orders/:id", updateOrder);
  app.post("/orders/:id/review", addReview);
}

export { orderRoutes };
` },
  { path: "backend/src/routes/users.ts", content: `import bcrypt from "bcrypt";

import { Order } from "../models/order";
import { User } from "../models/user";

import type { TApiHandler, TApiInstance, TApiPlugin, TApiReply, TApiRequest } from "../types/api";
import type { IUserInput, IUser } from "../types/user";

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sendValidationError(error: unknown, reply: TApiReply) {
  if (getErrorMessage(error).includes("E11000")) {
    return reply.code(409).send({ error: "Пользователь с таким логином или почтой уже есть" });
  }

  return reply.code(400).send({ error: getErrorMessage(error) });
}

async function getUsers(): ReturnType<TApiHandler> {
  return await User.find();
}

async function createUser(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  const user = request.body as IUser;

  if (typeof user.password !== "string") {
    return reply.code(400).send({ error: "Пароль обязательно заполнить строкой" });
  }

  try {
    const password = await bcrypt.hash(user.password, 10);
    const createdUser = await User.create({ ...user, password });

    return reply.code(201).send(createdUser);
  } catch (error) {
    return sendValidationError(error, reply);
  }
}

async function loginUser(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  const { login, password } = request.body as {login: string, password: string};

  if (typeof login !== "string" || typeof password !== "string") {
    return reply.code(400).send({ error: "Нужно передать строковые login и password" });
  }

  const ADMIN_LOGIN = "Conf2027";
  const ADMIN_PASSWORD = "Demo77"

  if (login === ADMIN_LOGIN) {
    const admin = await User.findOne({ login: ADMIN_LOGIN });

    if (!admin || password !== ADMIN_PASSWORD) {
      return reply.code(401).send({ error: "Некорректный логин или пароль" });
    }

    return reply.code(200).send({ ...admin, isAdmin: true });
  }

  try {
    const user = await User.findOne({ login });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return reply.code(401).send({ error: "Некорректный логин или пароль" });
    }

    return reply.code(200).send(await User.findById(user._id));
  } catch (error) {
    return reply.code(400).send({ error: getErrorMessage(error) });
  }
}

async function getUser(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  const user = await User.findById(request.params.id);

  if (!user) {
    return reply.code(404).send({ error: "Пользователь не найден" });
  }

  const orders = await Order.find({ userId: user._id });

  return { ...user, orders };
}

async function updateUser(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  const body = (request.body ?? {}) as Partial<IUserInput>;
  const update =
    typeof body.password === "string"
      ? { ...body, password: await bcrypt.hash(body.password, 10) }
      : body;

  try {
    const user = await User.findOneAndUpdate({ _id: request.params.id }, { $set: update }, { new: true });

    if (!user) {
      return reply.code(404).send({ error: "Пользователь не найден" });
    }

    return reply.code(204).send();
  } catch (error) {
    return sendValidationError(error, reply);
  }
}

async function deleteUser(request: TApiRequest, reply: TApiReply): ReturnType<TApiHandler> {
  const result = await User.deleteOne({ _id: request.params.id });

  if (result.deletedCount === 0) {
    return reply.code(404).send({ error: "Пользователь не найден" });
  }

  return { deleted: result.deletedCount };
}

async function userRoutes(app: TApiInstance): ReturnType<TApiPlugin> {
  app.get("/users", getUsers);
  app.post("/users", createUser);
  app.post("/login", loginUser);
  app.get("/users/:id", getUser);
  app.patch("/users/:id", updateUser);
  app.delete("/users/:id", deleteUser);
}

export { userRoutes };
` },
  { path: "backend/src/types/api.ts", content: `import type { FastifyInstance, FastifyReply, FastifyRequest, RegisterOptions } from "fastify";

export type TApiInstance = FastifyInstance;

export type TApiPlugin = (instance: TApiInstance, options?: TApiRegisterOptions) => Promise<void>;

export type TApiRequest<TParams = Record<string, string>> = FastifyRequest<TParams>;

export type TApiReply = FastifyReply;

export type TApiRegisterOptions = RegisterOptions;

export type TApiHandler<TParams = Record<string, string>> = (
  request: TApiRequest<TParams>,
  reply: TApiReply,
) => Promise<unknown>;
` },
  { path: "backend/src/types/order.ts", content: `export type TOrderRoom = "Аудитория" | "Коворкинг" | "Кинозал";

export type TOrderPayment = "При очном посещении" | "Перевод по системе СБП";

export type TOrderStatus = "Новая" | "Мероприятие назначено" | "Завершено";

export const ADMIN_STATUSES = ["Мероприятие назначено", "Завершено"];

export interface IOrder {
  _id: string;
  userId: string;
  room: TOrderRoom;
  startDate: string;
  payment: TOrderPayment;
  status: TOrderStatus;
  review?: string;
  createdAt: string;
}

export interface IOrderInput {
  userId: string;
  room: TOrderRoom;
  startDate: string;
  payment: TOrderPayment;
}

export interface IOrderStatusInput {
  status: TOrderStatus;
}

export interface IOrderReviewInput {
  review: string;
}
` },
  { path: "backend/src/types/user.ts", content: `import type { IOrder } from "./order";

export interface IUser {
  _id: string;
  login: string;
  password: string;
  fullName: string;
  phone: string;
  email: string;
  createdAt: string;
  orders?: IOrder[];
  isAdmin?: boolean;
}

export interface IUserInput {
  login: string;
  password: string;
  fullName: string;
  phone: string;
  email: string;
}
` },
  { path: "backend/src/app.ts", content: `import Fastify from "fastify";
import mongoose from "mongoose";

import { orderRoutes } from "./routes/orders";
import { userRoutes } from "./routes/users";

const app = Fastify();

async function start() {
  await mongoose.connect("memory://playground");
  await app.register(userRoutes, { prefix: "/api" });
  await app.register(orderRoutes, { prefix: "/api" });
  await app.listen({ port: 3000, host: "127.0.0.1" });
  console.log(\`Сервер запущен\`);
}

start();
` },
  { path: "backend/package.json", content: `{
  "name": "backend",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/app.ts"
  },
  "dependencies": {
    "bcrypt": "6.0.0",
    "fastify": "5.12.8",
    "mongoose": "9.12.3"
  }
}
` },
  { path: "frontend/src/components/UserCard.vue", content: `<template>
  <div class="card">
    <b>{{ props.user.fullName }}</b>
    <div>Логин: {{ props.user.login }}</div>
    <a :href="\`mailto:\${props.user.email}\`">{{ props.user.email }}</a>
    <a :href="\`tel:\${props.user.phone}\`">{{ props.user.phone }}</a>
  </div>
</template>

<script setup lang="ts">
import type { IUser } from "../types/user";

interface IProps {
  user: IUser;
}

const props = defineProps<IProps>();
</script>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 8px;
  background: var(--color-gray-light);
}
</style>
` },
  { path: "frontend/src/constants/api.ts", content: `export const API_URL = "http://localhost:3000/api";
` },
  { path: "frontend/src/pages/HomePage.vue", content: `<template>
  <div class="page">
    <h1>{{ title }}</h1>
    <p>Тут можно писать фронтенд и бэкенд на Javascript!</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";

const title = ref("Добро пожаловать!");
</script>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
` },
  { path: "frontend/src/pages/UserListPage.vue", content: `<template>
  <div class="page">
    <h1>Пользователи</h1>

    <div v-if="users.length > 0" class="users">
      <div v-for="user in users" :key="user._id">
        <UserCard :user="user" />
      </div>
    </div>

    <div v-else>Пользователей пока нет в базе данных.</div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";

import UserCard from "../components/UserCard.vue";

import { API_URL } from "../constants/api";
import type { IUser } from "../types/user";

const users = ref<IUser[]>([]);

async function loadUsers() {
  try {
    const response = await fetch(\`\${API_URL}/users\`);
    const data = await response.json();
    users.value = data;
  } catch (error) {
    console.log(error)
  }
}

onMounted(async () => {
  await loadUsers()
});
</script>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.users {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
` },
  { path: "frontend/src/router/index.ts", content: `import { createRouter, createWebHashHistory } from "vue-router";

import HomePage from "../pages/HomePage.vue";
import UserListPage from "../pages/UserListPage.vue";

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", name: "home", component: HomePage },
    { path: "/users", name: "users", component: UserListPage },
  ],
});
` },
  { path: "frontend/src/styles/style.css", content: `:root {
  --color-primary: #2f6fed;
  --color-primary-dark: #1e56c8;
  --color-error: #e03131;
  --color-success: #2f9e44;
  --color-white: #fff;
  --color-gray-light: #ddd;
  --color-gray: #bbb;
  --color-gray-dark: #777;
  --color-black: #000;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: system-ui, sans-serif;
}

a {
  color: var(--color-primary);
  text-decoration: none;
  transition: 200ms;
}

a:hover {
  color: var(--color-primary-dark);
}
` },
  { path: "frontend/src/types/order.ts", content: `export type TOrderRoom = "Аудитория" | "Коворкинг" | "Кинозал";

export type TOrderPayment = "При очном посещении" | "Перевод по системе СБП";

export type TOrderStatus = "Новая" | "Мероприятие назначено" | "Завершено";

export interface IOrder {
  _id: string;
  userId: string;
  room: TOrderRoom;
  startDate: string;
  payment: TOrderPayment;
  status: TOrderStatus;
  review?: string;
  createdAt?: string;
}
` },
  { path: "frontend/src/types/user.ts", content: `import type { IOrder } from "./order";

export interface IUser {
  _id: string;
  login: string;
  fullName: string;
  phone: string;
  email: string;
  createdAt?: string;
  orders?: IOrder[];
  isAdmin?: boolean;
}

export interface IUserInput {
  login: string;
  password: string;
  fullName: string;
  phone: string;
  email: string;
}
` },
  { path: "frontend/src/App.vue", content: `<script setup>
import { ref } from "vue";

const page = ref(1);
</script>

<template>
  <button @click="page = 1">1</button>
  <button @click="page = 2">2</button>

  <p v-if="page === 1">Первая страница, тут текст</p>
  <p v-else>Вторая страница, а тут другой текст</p>
</template>
` },
  { path: "frontend/src/main.ts", content: `import { createApp } from "vue";

import App from "./App.vue";
import { router } from "./router";

import "./styles/style.css";

createApp(App).use(router).mount("#app");
` },
  { path: "frontend/index.html", content: `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <title>Мое приложение</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
` },
  { path: "frontend/package.json", content: `{
  "name": "frontend",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite"
  },
  "dependencies": {
    "vue": "3.5.45",
    "vue-router": "5.5.1"
  }
}
` },
  { path: "README.md", content: `ТЗ Демо-экзамена

1. Страница регистрации. На данной странице необходимо предусмотреть
добавление пользователя в систему. Пользователю необходимо предоставить
возможность ввести уникальный логин (латиница и цифры, не менее 6
символов), пароль (минимум 8 символов), ФИО (символы кириллицы и
пробелы), телефон (формат: 8(XXX)XXX-XX-XX), адрес электронной почты
(формат: электронной почты). Все поля обязательны для заполнения. По кнопке
«Создать пользователя» данные заносятся в базу данных.

2. Страница авторизации. На данной странице необходимо предусмотреть
возможность ввода логина и пароля для зарегистрированных пользователей.
Попытки некорректного ввода логина и пароля должны сопровождаться
сообщениями. Предусмотрите переход между авторизацией и регистрацией в 
виде кнопки или ссылки с текстом "Еще не зарегистрированы? Регистрация" и
обратно (на странице регистрации).

3. Страница просмотра заявок. На данной странице авторизованный
пользователь имеет возможность просмотреть свои ранее оставленные заявки, а
также оставить отзыв о качестве проведенного мероприятия.

4. Страница формирования заявки. Пользователь указывает нужное
помещение для конференции (введя его название в соответствующее поле).
Также пользователь указывает желаемую дату начала конференции, внося дату
в предназначенное для этого текстовое поле. Помимо этого, пользователь
должен выбрать удобный для него способ оплаты: при очном посещении или
переводом по системе СБП. После формирования заявки и нажатия на кнопку
«Отправить», заявка направляется на рассмотрение администратору портала.

5. Панель администратора. Доступ в панель администратора
осуществляется по логину Conf2027 и паролю Demo77. В панели
администратора видны все заявки от зарегистрированных пользователей.
Изначально заявка имеет статус «Новая». После просмотра администратор
может сменить статус заявки на «Мероприятие назначено» или «Завершено».
` },
];

const DATABASE = "{\"collections\":[{\"name\":\"Order\",\"documents\":[]},{\"name\":\"User\",\"documents\":[]}]}";

const PAYLOAD = { files: PROJECT, database: DATABASE };



export default PAYLOAD;

