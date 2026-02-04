// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "IWebSocket.h"
#include "ZhoWebSocket.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnZhoConnected, bool, bSuccess);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnZhoMessage, const FString&, Message);
DECLARE_DYNAMIC_MULTICAST_DELEGATE(FOnZhoDisconnected);

/**
 * WebSocket 客户端 - 连接到 Zho IDE 后端
 */
UCLASS(BlueprintType, Blueprintable)
class ZHOCLIENT_API UZhoWebSocket : public UObject
{
	GENERATED_BODY()

public:
	UZhoWebSocket();
	virtual ~UZhoWebSocket();

	/** 连接到 Zho IDE */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void Connect(const FString& Url = TEXT("ws://localhost:8081"));

	/** 断开连接 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void Disconnect();

	/** 发送消息 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void SendMessage(const FString& Message);

	/** 发送 JSON 对象 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void SendJson(const FString& Type, const TMap<FString, FString>& Data);

	/** 是否已连接 */
	UFUNCTION(BlueprintPure, Category = "Zho")
	bool IsConnected() const;

	/** 连接成功事件 */
	UPROPERTY(BlueprintAssignable, Category = "Zho|Events")
	FOnZhoConnected OnConnected;

	/** 收到消息事件 */
	UPROPERTY(BlueprintAssignable, Category = "Zho|Events")
	FOnZhoMessage OnMessage;

	/** 断开连接事件 */
	UPROPERTY(BlueprintAssignable, Category = "Zho|Events")
	FOnZhoDisconnected OnDisconnected;

private:
	void OnWebSocketConnected();
	void OnWebSocketConnectionError(const FString& Error);
	void OnWebSocketClosed(int32 StatusCode, const FString& Reason, bool bWasClean);
	void OnWebSocketMessage(const FString& Message);

	TSharedPtr<IWebSocket> WebSocket;
	bool bIsConnected;
	FString ServerUrl;
};
